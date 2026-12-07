import { Injectable, NotFoundException } from '@nestjs/common';
import {
  GroceryEntrySource,
  GroceryEntryStatus,
} from '@prisma/client';
import { ActivityService } from '../activity/activity.service';
import {
  areUnitsCompatible,
  convertQuantity,
  roundQuantity,
} from '../common/units/unit-converter';
import { toDecimal } from '../common/utils/decimal.util';
import { InventoryCalculationService } from '../inventory/inventory-calculation.service';
import { PrismaService } from '../prisma/prisma.service';
import { RecipesService } from '../recipes/recipes.service';
import {
  ApplySuggestionsToListDto,
  RestockPredictionQueryDto,
} from './dto/suggestions.dto';

@Injectable()
export class SuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculationService: InventoryCalculationService,
    private readonly recipesService: RecipesService,
    private readonly activityService: ActivityService,
  ) {}

  getLowStock(householdId: string) {
    return this.calculationService.computeLowStockSuggestions(householdId);
  }

  getExpiring(householdId: string) {
    return this.calculationService.computeExpiryBuckets(householdId);
  }

  getRestockPredictions(
    householdId: string,
    query: RestockPredictionQueryDto,
  ) {
    return this.calculationService.computeRestockPredictions(
      householdId,
      query.lookbackDays,
      query.coverDays,
    );
  }

  async getRecipeSuggestions(householdId: string) {
    const [recipes, expiryBuckets] = await Promise.all([
      this.prisma.recipe.findMany({
        where: { householdId },
        select: { id: true, name: true, servings: true, prepTime: true },
      }),
      this.calculationService.computeExpiryBuckets(householdId),
    ]);

    const expiringSoonItemIds = new Set<string>([
      ...expiryBuckets.within1Day.map((e) => e.itemId),
      ...expiryBuckets.within3Days.map((e) => e.itemId),
      ...expiryBuckets.within7Days.map((e) => e.itemId),
    ]);

    const evaluated = await Promise.all(
      recipes.map(async (recipe) => {
        const availability = await this.recipesService.checkAvailability(
          householdId,
          recipe.id,
        );
        const totalIngredients = availability.ingredients.length;
        const satisfiedCount = availability.ingredients.filter(
          (i) => i.satisfied,
        ).length;
        const usesExpiringItems = availability.ingredients.some((i) =>
          expiringSoonItemIds.has(i.itemId),
        );

        return {
          ...availability,
          prepTime: recipe.prepTime,
          matchPercentage:
            totalIngredients > 0
              ? Math.round((satisfiedCount / totalIngredients) * 100)
              : 100,
          usesExpiringItems,
        };
      }),
    );

    evaluated.sort((a, b) => {
      if (a.canCook !== b.canCook) return a.canCook ? -1 : 1;
      if (a.usesExpiringItems !== b.usesExpiringItems) {
        return a.usesExpiringItems ? -1 : 1;
      }
      return b.matchPercentage - a.matchPercentage;
    });

    return evaluated;
  }

  async applyLowStockToGroceryList(
    householdId: string,
    userId: string,
    dto: ApplySuggestionsToListDto,
  ) {
    const list = await this.prisma.groceryList.findFirst({
      where: { id: dto.groceryListId, householdId },
    });
    if (!list) {
      throw new NotFoundException('Grocery list not found');
    }

    const suggestions =
      await this.calculationService.computeLowStockSuggestions(householdId);
    const selected = dto.itemIds?.length
      ? suggestions.filter((s) => dto.itemIds!.includes(s.itemId))
      : suggestions;

    return this.prisma.$transaction(async (tx) => {
      const created = [];
      const skipped = [];

      for (const s of selected) {
        if (s.recommendedRestockQty <= 0) {
          skipped.push({ itemId: s.itemId, reason: 'Already covered' });
          continue;
        }

        const existingPending = await tx.groceryEntry.findFirst({
          where: {
            groceryListId: list.id,
            itemId: s.itemId,
            status: GroceryEntryStatus.PENDING,
          },
        });

        if (existingPending) {
          // Avoid duplicate suggestions on the same grocery list
          const existingInDefault = areUnitsCompatible(
            existingPending.unit,
            s.defaultUnit,
          )
            ? convertQuantity(
                toDecimal(existingPending.quantity),
                existingPending.unit,
                s.defaultUnit,
              )
            : toDecimal(existingPending.quantity);

          skipped.push({
            itemId: s.itemId,
            reason: `Already pending (${roundQuantity(existingInDefault).toString()} ${s.defaultUnit})`,
          });
          continue;
        }

        const entry = await tx.groceryEntry.create({
          data: {
            groceryListId: list.id,
            itemId: s.itemId,
            category: s.category,
            quantity: s.recommendedRestockQty,
            unit: s.defaultUnit,
            source: GroceryEntrySource.LOW_STOCK,
            addedBy: userId,
            notes: `Auto-suggested restock (usable: ${s.usableStock}, min: ${s.minStockQty})`,
          },
        });

        created.push(entry);
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'SUGGESTIONS_APPLIED_TO_LIST',
          entityType: 'GroceryList',
          entityId: list.id,
          metadata: { createdCount: created.length, skippedCount: skipped.length },
        },
        tx,
      );

      return {
        groceryListId: list.id,
        createdCount: created.length,
        skippedCount: skipped.length,
        created,
        skipped,
      };
    });
  }
}

import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  GroceryEntrySource,
  GroceryEntryStatus,
  Prisma,
  Unit,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { ActivityService } from '../activity/activity.service';
import { buildPaginatedResponse } from '../common/dto/pagination.dto';
import {
  areUnitsCompatible,
  convertQuantity,
  roundQuantity,
} from '../common/units/unit-converter';
import { toDecimal } from '../common/utils/decimal.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddRecipeToGroceryListDto,
  CreateRecipeDto,
  RecipeIngredientDto,
  RecipeQueryDto,
  UpdateRecipeDto,
} from './dto/recipes.dto';

export interface IngredientAvailability {
  itemId: string;
  itemName: string;
  category: string;
  requiredQty: number;
  requiredUnit: Unit;
  availableQty: number;
  availableUnit: Unit;
  missingQty: number;
  missingUnit: Unit;
  unitCompatible: boolean;
  satisfied: boolean;
}

@Injectable()
export class RecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: ActivityService,
  ) {}

  private async validateAndConsolidateIngredients(
    householdId: string,
    ingredients: RecipeIngredientDto[],
  ) {
    const itemIds = [...new Set(ingredients.map((i) => i.itemId))];
    const items = await this.prisma.item.findMany({
      where: { householdId, id: { in: itemIds } },
      select: { id: true, name: true, defaultUnit: true },
    });

    if (items.length !== itemIds.length) {
      throw new NotFoundException(
        'One or more recipe ingredient items were not found in this household',
      );
    }

    const itemMap = new Map(items.map((i) => [i.id, i]));
    const consolidated = new Map<
      string,
      { itemId: string; quantity: Decimal; unit: Unit; notes: string | null }
    >();

    for (const ing of ingredients) {
      const item = itemMap.get(ing.itemId)!;
      if (!areUnitsCompatible(ing.unit, item.defaultUnit)) {
        throw new UnprocessableEntityException(
          `Ingredient unit ${ing.unit} for ${item.name} is incompatible with item unit ${item.defaultUnit}`,
        );
      }

      const existing = consolidated.get(ing.itemId);
      if (!existing) {
        consolidated.set(ing.itemId, {
          itemId: ing.itemId,
          quantity: new Decimal(ing.quantity),
          unit: ing.unit,
          notes: ing.notes?.trim() || null,
        });
      } else {
        const added = convertQuantity(ing.quantity, ing.unit, existing.unit);
        existing.quantity = existing.quantity.add(added);
      }
    }

    return [...consolidated.values()].map((c) => ({
      itemId: c.itemId,
      quantity: roundQuantity(c.quantity).toNumber(),
      unit: c.unit,
      notes: c.notes,
    }));
  }

  async create(householdId: string, userId: string, dto: CreateRecipeDto) {
    const consolidated = await this.validateAndConsolidateIngredients(
      householdId,
      dto.ingredients,
    );

    return this.prisma.$transaction(async (tx) => {
      const recipe = await tx.recipe.create({
        data: {
          householdId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          servings: dto.servings ?? 2,
          prepTime: dto.prepTime ?? null,
          instructions: dto.instructions?.trim() || null,
          createdById: userId,
          ingredients: {
            create: consolidated,
          },
        },
        include: {
          ingredients: {
            include: {
              item: { select: { id: true, name: true, defaultUnit: true } },
            },
          },
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECIPE_CREATED',
          entityType: 'Recipe',
          entityId: recipe.id,
          metadata: { name: recipe.name },
        },
        tx,
      );

      return recipe;
    });
  }

  async list(householdId: string, query: RecipeQueryDto) {
    const where: Prisma.RecipeWhereInput = {
      householdId,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.recipe.findMany({
        where,
        include: {
          ingredients: {
            include: {
              item: { select: { id: true, name: true, defaultUnit: true } },
            },
          },
        },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.recipe.count({ where }),
    ]);

    return buildPaginatedResponse(items, total, query.page, query.limit);
  }

  async getDetail(householdId: string, recipeId: string) {
    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, householdId },
      include: {
        ingredients: {
          include: {
            item: {
              select: { id: true, name: true, category: true, defaultUnit: true },
            },
          },
        },
      },
    });
    if (!recipe) {
      throw new NotFoundException('Recipe not found');
    }
    return recipe;
  }

  async update(
    householdId: string,
    userId: string,
    recipeId: string,
    dto: UpdateRecipeDto,
  ) {
    const existing = await this.prisma.recipe.findFirst({
      where: { id: recipeId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Recipe not found');
    }

    const consolidated = dto.ingredients
      ? await this.validateAndConsolidateIngredients(householdId, dto.ingredients)
      : null;

    return this.prisma.$transaction(async (tx) => {
      if (consolidated) {
        await tx.recipeIngredient.deleteMany({ where: { recipeId } });
      }

      const updated = await tx.recipe.update({
        where: { id: recipeId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.servings !== undefined ? { servings: dto.servings } : {}),
          ...(dto.prepTime !== undefined ? { prepTime: dto.prepTime } : {}),
          ...(dto.instructions !== undefined
            ? { instructions: dto.instructions?.trim() || null }
            : {}),
          ...(consolidated ? { ingredients: { create: consolidated } } : {}),
        },
        include: {
          ingredients: {
            include: {
              item: { select: { id: true, name: true, defaultUnit: true } },
            },
          },
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECIPE_UPDATED',
          entityType: 'Recipe',
          entityId: recipeId,
        },
        tx,
      );

      return updated;
    });
  }

  async delete(householdId: string, userId: string, recipeId: string) {
    const existing = await this.prisma.recipe.findFirst({
      where: { id: recipeId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Recipe not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.recipe.delete({ where: { id: recipeId } });
      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECIPE_DELETED',
          entityType: 'Recipe',
          entityId: recipeId,
          metadata: { name: existing.name },
        },
        tx,
      );
    });

    return { deleted: true, id: recipeId };
  }

  async checkAvailability(
    householdId: string,
    recipeId: string,
    targetServings?: number,
    now: Date = new Date(),
  ) {
    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, householdId },
      include: {
        ingredients: {
          include: {
            item: {
              include: { lots: true },
            },
          },
        },
      },
    });
    if (!recipe) {
      throw new NotFoundException('Recipe not found');
    }

    const servings = targetServings ?? recipe.servings;
    const scaleFactor = new Decimal(servings).div(recipe.servings);

    const breakdown: IngredientAvailability[] = recipe.ingredients.map((ing) => {
      const requiredQty = toDecimal(ing.quantity).mul(scaleFactor);

      let usableInItemDefault = new Decimal(0);
      for (const lot of ing.item.lots) {
        const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
        if (remaining.lte(0)) continue;
        if (lot.expiryAt !== null && lot.expiryAt <= now) continue;

        const inDefault = areUnitsCompatible(lot.unit, ing.item.defaultUnit)
          ? convertQuantity(remaining, lot.unit, ing.item.defaultUnit)
          : remaining;
        usableInItemDefault = usableInItemDefault.add(inDefault);
      }

      const unitCompatible = areUnitsCompatible(
        ing.item.defaultUnit,
        ing.unit,
      );
      if (!unitCompatible) {
        return {
          itemId: ing.itemId,
          itemName: ing.item.name,
          category: ing.item.category,
          requiredQty: roundQuantity(requiredQty).toNumber(),
          requiredUnit: ing.unit,
          availableQty: roundQuantity(usableInItemDefault).toNumber(),
          availableUnit: ing.item.defaultUnit,
          missingQty: roundQuantity(requiredQty).toNumber(),
          missingUnit: ing.unit,
          unitCompatible: false,
          satisfied: false,
        };
      }

      const availableInIngUnit = convertQuantity(
        usableInItemDefault,
        ing.item.defaultUnit,
        ing.unit,
      );
      const missingQty = Decimal.max(0, requiredQty.sub(availableInIngUnit));

      return {
        itemId: ing.itemId,
        itemName: ing.item.name,
        category: ing.item.category,
        requiredQty: roundQuantity(requiredQty).toNumber(),
        requiredUnit: ing.unit,
        availableQty: roundQuantity(availableInIngUnit).toNumber(),
        availableUnit: ing.unit,
        missingQty: roundQuantity(missingQty).toNumber(),
        missingUnit: ing.unit,
        unitCompatible: true,
        satisfied: missingQty.lte(0),
      };
    });

    const missingCount = breakdown.filter((b) => !b.satisfied).length;

    return {
      recipeId: recipe.id,
      recipeName: recipe.name,
      baseServings: recipe.servings,
      targetServings: servings,
      scaleFactor: scaleFactor.toDecimalPlaces(3).toNumber(),
      canCook: missingCount === 0,
      missingCount,
      ingredients: breakdown,
    };
  }

  async addMissingToGroceryList(
    householdId: string,
    userId: string,
    recipeId: string,
    dto: AddRecipeToGroceryListDto,
  ) {
    const list = await this.prisma.groceryList.findFirst({
      where: { id: dto.groceryListId, householdId },
    });
    if (!list) {
      throw new NotFoundException('Target grocery list not found');
    }

    const availability = await this.checkAvailability(
      householdId,
      recipeId,
      dto.servings,
    );
    const missingIngredients = availability.ingredients.filter(
      (i) => i.missingQty > 0,
    );

    return this.prisma.$transaction(async (tx) => {
      const addedOrUpdated = [];

      for (const ing of missingIngredients) {
        const existingPending = await tx.groceryEntry.findFirst({
          where: {
            groceryListId: list.id,
            itemId: ing.itemId,
            status: GroceryEntryStatus.PENDING,
          },
        });

        if (existingPending) {
          if (areUnitsCompatible(ing.missingUnit, existingPending.unit)) {
            const addedInExistingUnit = convertQuantity(
              ing.missingQty,
              ing.missingUnit,
              existingPending.unit,
            );
            const updated = await tx.groceryEntry.update({
              where: { id: existingPending.id },
              data: {
                quantity: roundQuantity(
                  toDecimal(existingPending.quantity).add(addedInExistingUnit),
                ).toNumber(),
              },
            });
            addedOrUpdated.push({ action: 'merged', entry: updated });
          } else {
            // Incompatible existing list entry unit: skip invalid unit conversion and create separate entry
            const created = await tx.groceryEntry.create({
              data: {
                groceryListId: list.id,
                itemId: ing.itemId,
                category: ing.category,
                quantity: ing.missingQty,
                unit: ing.missingUnit,
                source: GroceryEntrySource.RECIPE,
                addedBy: userId,
                notes: `From recipe: ${availability.recipeName}`,
              },
            });
            addedOrUpdated.push({ action: 'created', entry: created });
          }
        } else {
          const created = await tx.groceryEntry.create({
            data: {
              groceryListId: list.id,
              itemId: ing.itemId,
              category: ing.category,
              quantity: ing.missingQty,
              unit: ing.missingUnit,
              source: GroceryEntrySource.RECIPE,
              addedBy: userId,
              notes: `From recipe: ${availability.recipeName}`,
            },
          });
          addedOrUpdated.push({ action: 'created', entry: created });
        }
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECIPE_ADDED_TO_GROCERY_LIST',
          entityType: 'Recipe',
          entityId: recipeId,
          metadata: {
            groceryListId: list.id,
            servings: availability.targetServings,
            itemsProcessed: addedOrUpdated.length,
          },
        },
        tx,
      );

      return {
        recipeId,
        groceryListId: list.id,
        servings: availability.targetServings,
        addedOrUpdated,
      };
    });
  }
}

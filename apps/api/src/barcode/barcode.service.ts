import {
  BadRequestException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Prisma, Unit } from '@prisma/client';
import { ActivityService } from '../activity/activity.service';
import { validateBarcode } from '../common/utils/barcode-validator';
import { PrismaService } from '../prisma/prisma.service';
import {
  BARCODE_PROVIDER,
  BarcodeProvider,
} from './barcode-provider.interface';
import { BarcodeCorrectionDto } from './dto/barcode.dto';

@Injectable()
export class BarcodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: ActivityService,
    @Inject(BARCODE_PROVIDER) private readonly barcodeProvider: BarcodeProvider,
  ) {}

  async lookup(householdId: string, rawCode: string) {
    const validation = validateBarcode(rawCode);
    if (!validation.valid) {
      throw new BadRequestException(validation.error ?? 'Invalid barcode');
    }

    const code = validation.normalized;
    const now = new Date();

    // 1. Check local household inventory item first
    const localItem = await this.prisma.item.findFirst({
      where: { householdId, barcode: code },
    });
    if (localItem) {
      return {
        found: true,
        barcode: code,
        format: validation.format,
        source: 'HOUSEHOLD_INVENTORY',
        allowManualEntry: false,
        itemId: localItem.id,
        product: {
          name: localItem.name,
          brand: localItem.brand,
          category: localItem.category,
          defaultUnit: localItem.defaultUnit,
        },
      };
    }

    // 2. Check barcode cache
    const cached = await this.prisma.barcodeCache.findUnique({
      where: { barcode: code },
    });
    if (cached && (!cached.expiresAt || cached.expiresAt > now) && cached.name) {
      return {
        found: true,
        barcode: code,
        format: cached.format ?? validation.format,
        source: 'CACHE',
        provider: cached.provider,
        allowManualEntry: true,
        itemId: null,
        product: {
          name: cached.name,
          brand: cached.brand,
          category: cached.category,
          defaultUnit: cached.defaultUnit ?? Unit.PIECE,
        },
      };
    }

    // 3. Query external barcode provider (via FastAPI Open Food Facts integration)
    const external = await this.barcodeProvider.lookup(code);
    if (external.found && external.name) {
      const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      await this.prisma.barcodeCache.upsert({
        where: { barcode: code },
        create: {
          barcode: code,
          format: validation.format,
          name: external.name.slice(0, 200),
          brand: external.brand?.slice(0, 140) ?? null,
          category: external.category?.slice(0, 100) ?? null,
          defaultUnit: external.defaultUnit ?? Unit.PIECE,
          provider: external.provider,
          rawPayload: external.rawPayload
            ? (external.rawPayload as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          fetchedAt: now,
          expiresAt,
        },
        update: {
          format: validation.format,
          name: external.name.slice(0, 200),
          brand: external.brand?.slice(0, 140) ?? null,
          category: external.category?.slice(0, 100) ?? null,
          defaultUnit: external.defaultUnit ?? Unit.PIECE,
          provider: external.provider,
          rawPayload: external.rawPayload
            ? (external.rawPayload as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          fetchedAt: now,
          expiresAt,
        },
      });

      return {
        found: true,
        barcode: code,
        format: validation.format,
        source: 'EXTERNAL_PROVIDER',
        provider: external.provider,
        allowManualEntry: true,
        itemId: null,
        product: {
          name: external.name,
          brand: external.brand ?? null,
          category: external.category ?? 'Uncategorized',
          defaultUnit: external.defaultUnit ?? Unit.PIECE,
        },
      };
    }

    // 4. Clean unknown barcode fallback (no fabricated prefix assumptions!)
    return {
      found: false,
      barcode: code,
      format: validation.format,
      source: 'NONE',
      provider: external.provider,
      allowManualEntry: true,
      suggestedAction: 'MANUAL_ENTRY',
      itemId: null,
      product: null,
    };
  }

  async correctOrRegister(
    householdId: string,
    userId: string,
    rawCode: string,
    dto: BarcodeCorrectionDto,
  ) {
    const validation = validateBarcode(rawCode);
    if (!validation.valid) {
      throw new BadRequestException(validation.error ?? 'Invalid barcode');
    }

    const code = validation.normalized;
    const unit = dto.defaultUnit ?? Unit.PIECE;

    return this.prisma.$transaction(async (tx) => {
      const cacheEntry = await tx.barcodeCache.upsert({
        where: { barcode: code },
        create: {
          barcode: code,
          format: validation.format,
          name: dto.name.trim(),
          brand: dto.brand?.trim() || null,
          category: dto.category?.trim() || 'Uncategorized',
          defaultUnit: unit,
          provider: 'MANUAL',
          expiresAt: null,
        },
        update: {
          name: dto.name.trim(),
          brand: dto.brand?.trim() || null,
          category: dto.category?.trim() || 'Uncategorized',
          defaultUnit: unit,
          provider: 'MANUAL',
          expiresAt: null,
        },
      });

      let householdItem = null;
      if (dto.upsertHouseholdItem) {
        const existing = await tx.item.findFirst({
          where: { householdId, barcode: code },
        });
        if (existing) {
          householdItem = await tx.item.update({
            where: { id: existing.id },
            data: {
              name: dto.name.trim(),
              brand: dto.brand?.trim() || null,
              category: dto.category?.trim() || existing.category,
              defaultUnit: unit,
            },
          });
        } else {
          householdItem = await tx.item.create({
            data: {
              householdId,
              barcode: code,
              name: dto.name.trim(),
              brand: dto.brand?.trim() || null,
              category: dto.category?.trim() || 'Uncategorized',
              defaultUnit: unit,
            },
          });
        }
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'BARCODE_MANUAL_CORRECTION',
          entityType: 'BarcodeCache',
          entityId: cacheEntry.id,
          metadata: { barcode: code, name: dto.name.trim() },
        },
        tx,
      );

      return {
        barcode: code,
        format: validation.format,
        cacheEntry,
        householdItem,
      };
    });
  }
}

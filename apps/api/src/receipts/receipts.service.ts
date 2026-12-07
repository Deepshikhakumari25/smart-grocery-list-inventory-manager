import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConsumptionType,
  Prisma,
  ReceiptConfirmationStatus,
  ReceiptOcrStatus,
  Unit,
} from '@prisma/client';
import { createHash } from 'crypto';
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
import { emitHouseholdEvent } from '../realtime/realtime.events';
import {
  ConfirmReceiptDto,
  CreateManualReceiptDto,
  ReceiptLineInputDto,
  ReceiptQueryDto,
  UpdateReceiptDraftDto,
  UpdateReceiptLinesDto,
} from './dto/receipts.dto';
import { OCR_PROVIDER, OcrProvider } from './ocr-provider.interface';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
]);

@Injectable()
export class ReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly activityService: ActivityService,
    @Inject(OCR_PROVIDER) private readonly ocrProvider: OcrProvider,
  ) {}

  private validateUploadedFile(file?: Express.Multer.File) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Receipt file is required and cannot be empty');
    }

    const maxBytes =
      this.configService.get<number>('ingest.maxReceiptFileBytes') ??
      10 * 1024 * 1024;
    if (file.size > maxBytes || file.buffer.length > maxBytes) {
      throw new BadRequestException(
        `Receipt file exceeds maximum allowed size (${maxBytes} bytes)`,
      );
    }

    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(
        `Unsupported receipt file MIME type: ${file.mimetype}`,
      );
    }

    const buf = file.buffer;
    if (file.mimetype === 'image/png') {
      const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      if (buf.length < 8 || !buf.subarray(0, 4).equals(pngMagic)) {
        throw new BadRequestException('Invalid PNG image signature');
      }
    } else if (file.mimetype === 'image/jpeg') {
      if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
        throw new BadRequestException('Invalid JPEG image signature');
      }
    } else if (file.mimetype === 'image/webp') {
      if (
        buf.length < 12 ||
        buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
        buf.subarray(8, 12).toString('ascii') !== 'WEBP'
      ) {
        throw new BadRequestException('Invalid WEBP image signature');
      }
    } else if (file.mimetype === 'application/pdf') {
      if (buf.length < 5 || buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new BadRequestException('Invalid PDF file signature');
      }
    } else if (file.mimetype === 'text/plain') {
      if (buf.includes(0x00)) {
        throw new BadRequestException('Text receipt cannot contain binary NUL bytes');
      }
    }
  }

  private async matchItemsByProductName(
    householdId: string,
    lines: Array<{ productName: string }>,
  ): Promise<Map<string, string>> {
    const items = await this.prisma.item.findMany({
      where: { householdId, isArchived: false },
      select: { id: true, name: true },
    });
    const map = new Map<string, string>();
    for (const line of lines) {
      const norm = line.productName.trim().toLowerCase();
      const exact = items.find((i) => i.name.trim().toLowerCase() === norm);
      if (exact) {
        map.set(line.productName, exact.id);
        continue;
      }
      const partial = items.find(
        (i) =>
          norm.includes(i.name.trim().toLowerCase()) ||
          i.name.trim().toLowerCase().includes(norm),
      );
      if (partial) {
        map.set(line.productName, partial.id);
      }
    }
    return map;
  }

  async uploadReceipt(
    householdId: string,
    userId: string,
    file: Express.Multer.File,
    storeId?: string,
  ) {
    this.validateUploadedFile(file);

    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    const existingDuplicate = await this.prisma.receiptImport.findFirst({
      where: { householdId, fileChecksum: checksum },
    });
    if (existingDuplicate) {
      throw new ConflictException(
        `Duplicate receipt upload detected (existing receipt ID: ${existingDuplicate.id})`,
      );
    }

    if (storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: storeId, householdId },
      });
      if (!store) {
        throw new NotFoundException('Store not found in this household');
      }
    }

    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      select: { currency: true },
    });

    const extraction = await this.ocrProvider.extractReceipt({
      buffer: file.buffer,
      fileName: file.originalname || 'receipt',
      mimeType: file.mimetype,
    });

    const matchedMap = await this.matchItemsByProductName(
      householdId,
      extraction.lines,
    );

    const parsedDate = extraction.receiptDate
      ? new Date(extraction.receiptDate)
      : null;
    const validReceiptDate =
      parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;

    // OCR output ALWAYS lands as DRAFT (never auto-confirmed into inventory)
    const created = await this.prisma.$transaction(async (tx) => {
      const receipt = await tx.receiptImport.create({
        data: {
          householdId,
          uploadedById: userId,
          storeId: storeId ?? null,
          storeNameRaw: extraction.storeName ?? null,
          fileName: file.originalname?.slice(0, 255) || 'receipt',
          fileMimeType: file.mimetype,
          fileSizeBytes: file.size,
          fileChecksum: checksum,
          ocrStatus:
            extraction.ocrStatus === 'PROCESSED'
              ? ReceiptOcrStatus.PROCESSED
              : extraction.ocrStatus === 'FAILED'
                ? ReceiptOcrStatus.FAILED
                : ReceiptOcrStatus.MANUAL,
          confirmationStatus: ReceiptConfirmationStatus.DRAFT,
          ocrProvider: extraction.provider,
          rawText: extraction.rawText ?? null,
          extractedPayload: extraction.rawPayload
            ? (extraction.rawPayload as Prisma.InputJsonValue)
            : { warnings: extraction.warnings },
          receiptDate: validReceiptDate,
          totalAmount:
            extraction.totalAmount !== null && extraction.totalAmount !== undefined
              ? new Decimal(extraction.totalAmount).toDecimalPlaces(2).toNumber()
              : null,
          currency:
            extraction.currency?.toUpperCase() ?? household?.currency ?? 'USD',
          lines: {
            create: extraction.lines.map((line, index) => ({
              lineNumber: line.lineNumber ?? index + 1,
              rawText: line.rawText?.slice(0, 400) ?? null,
              productName: line.productName.slice(0, 200),
              quantity: roundQuantity(line.quantity).toNumber(),
              unit: line.unit,
              unitPrice:
                line.unitPrice !== null && line.unitPrice !== undefined
                  ? new Decimal(line.unitPrice).toDecimalPlaces(2).toNumber()
                  : null,
              totalPrice:
                line.totalPrice !== null && line.totalPrice !== undefined
                  ? new Decimal(line.totalPrice).toDecimalPlaces(2).toNumber()
                  : null,
              matchedItemId: matchedMap.get(line.productName) ?? null,
              included: true,
            })),
          },
        },
        include: {
          lines: {
            include: {
              matchedItem: { select: { id: true, name: true, defaultUnit: true } },
            },
            orderBy: { lineNumber: 'asc' },
          },
          store: { select: { id: true, name: true } },
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECEIPT_UPLOADED',
          entityType: 'ReceiptImport',
          entityId: receipt.id,
          metadata: {
            ocrStatus: receipt.ocrStatus,
            lineCount: receipt.lines.length,
          },
        },
        tx,
      );

      return receipt;
    });

    return {
      receipt: created,
      warnings: extraction.warnings,
    };
  }

  async createManualReceipt(
    householdId: string,
    userId: string,
    dto: CreateManualReceiptDto,
  ) {
    if (dto.storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: dto.storeId, householdId },
      });
      if (!store) throw new NotFoundException('Store not found in this household');
    }

    await this.validateLineItemsBelongToHousehold(householdId, dto.lines);

    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      select: { currency: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.receiptImport.create({
        data: {
          householdId,
          uploadedById: userId,
          storeId: dto.storeId ?? null,
          storeNameRaw: dto.storeNameRaw?.trim() || null,
          ocrStatus: ReceiptOcrStatus.MANUAL,
          confirmationStatus: ReceiptConfirmationStatus.DRAFT,
          ocrProvider: 'manual-entry',
          receiptDate: dto.receiptDate ? new Date(dto.receiptDate) : null,
          totalAmount:
            dto.totalAmount !== undefined
              ? new Decimal(dto.totalAmount).toDecimalPlaces(2).toNumber()
              : null,
          currency: (dto.currency ?? household?.currency ?? 'USD').toUpperCase(),
          lines: {
            create: dto.lines.map((line, idx) => ({
              lineNumber: idx + 1,
              rawText: line.rawText ?? null,
              productName: line.productName.trim(),
              quantity: roundQuantity(line.quantity ?? 1).toNumber(),
              unit: line.unit ?? Unit.PIECE,
              unitPrice:
                line.unitPrice !== null && line.unitPrice !== undefined
                  ? new Decimal(line.unitPrice).toDecimalPlaces(2).toNumber()
                  : null,
              totalPrice:
                line.totalPrice !== null && line.totalPrice !== undefined
                  ? new Decimal(line.totalPrice).toDecimalPlaces(2).toNumber()
                  : null,
              matchedItemId: line.matchedItemId ?? null,
              expiryAt: line.expiryAt ? new Date(line.expiryAt) : null,
              included: line.included ?? true,
            })),
          },
        },
        include: {
          lines: { orderBy: { lineNumber: 'asc' } },
          store: { select: { id: true, name: true } },
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECEIPT_MANUAL_CREATED',
          entityType: 'ReceiptImport',
          entityId: receipt.id,
        },
        tx,
      );

      return receipt;
    });
  }

  private async validateLineItemsBelongToHousehold(
    householdId: string,
    lines: ReceiptLineInputDto[],
  ) {
    const matchedIds = [
      ...new Set(
        lines
          .map((l) => l.matchedItemId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (matchedIds.length === 0) return;

    const items = await this.prisma.item.findMany({
      where: { householdId, id: { in: matchedIds } },
      select: { id: true },
    });
    if (items.length !== matchedIds.length) {
      throw new NotFoundException(
        'One or more matched items do not belong to this household',
      );
    }
  }

  async listReceipts(householdId: string, query: ReceiptQueryDto) {
    const where: Prisma.ReceiptImportWhereInput = {
      householdId,
      ...(query.confirmationStatus
        ? { confirmationStatus: query.confirmationStatus }
        : {}),
      ...(query.search
        ? {
            OR: [
              { storeNameRaw: { contains: query.search, mode: 'insensitive' } },
              { fileName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.receiptImport.findMany({
        where,
        include: {
          store: { select: { id: true, name: true } },
          _count: { select: { lines: true } },
        },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.receiptImport.count({ where }),
    ]);

    return buildPaginatedResponse(items, total, query.page, query.limit);
  }

  async getReceipt(householdId: string, receiptId: string) {
    const receipt = await this.prisma.receiptImport.findFirst({
      where: { id: receiptId, householdId },
      include: {
        store: { select: { id: true, name: true } },
        lines: {
          include: {
            matchedItem: {
              select: { id: true, name: true, category: true, defaultUnit: true },
            },
          },
          orderBy: { lineNumber: 'asc' },
        },
      },
    });
    if (!receipt) {
      throw new NotFoundException('Receipt import not found');
    }
    return receipt;
  }

  async updateDraft(
    householdId: string,
    receiptId: string,
    dto: UpdateReceiptDraftDto,
  ) {
    const receipt = await this.prisma.receiptImport.findFirst({
      where: { id: receiptId, householdId },
    });
    if (!receipt) throw new NotFoundException('Receipt import not found');
    if (receipt.confirmationStatus !== ReceiptConfirmationStatus.DRAFT) {
      throw new ConflictException('Only DRAFT receipts can be edited');
    }

    if (dto.storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: dto.storeId, householdId },
      });
      if (!store) throw new NotFoundException('Store not found in this household');
    }

    return this.prisma.receiptImport.update({
      where: { id: receiptId },
      data: {
        ...(dto.storeId !== undefined ? { storeId: dto.storeId } : {}),
        ...(dto.storeNameRaw !== undefined
          ? { storeNameRaw: dto.storeNameRaw?.trim() || null }
          : {}),
        ...(dto.receiptDate !== undefined
          ? { receiptDate: dto.receiptDate ? new Date(dto.receiptDate) : null }
          : {}),
        ...(dto.totalAmount !== undefined
          ? {
              totalAmount:
                dto.totalAmount !== null
                  ? new Decimal(dto.totalAmount).toDecimalPlaces(2).toNumber()
                  : null,
            }
          : {}),
        ...(dto.currency !== undefined
          ? { currency: dto.currency.toUpperCase() }
          : {}),
      },
      include: {
        lines: { orderBy: { lineNumber: 'asc' } },
        store: { select: { id: true, name: true } },
      },
    });
  }

  async replaceLines(
    householdId: string,
    receiptId: string,
    dto: UpdateReceiptLinesDto,
  ) {
    const receipt = await this.prisma.receiptImport.findFirst({
      where: { id: receiptId, householdId },
    });
    if (!receipt) throw new NotFoundException('Receipt import not found');
    if (receipt.confirmationStatus !== ReceiptConfirmationStatus.DRAFT) {
      throw new ConflictException('Only DRAFT receipt lines can be modified');
    }

    await this.validateLineItemsBelongToHousehold(householdId, dto.lines);

    return this.prisma.$transaction(async (tx) => {
      await tx.receiptLine.deleteMany({ where: { receiptImportId: receiptId } });

      await tx.receiptLine.createMany({
        data: dto.lines.map((line, idx) => ({
          receiptImportId: receiptId,
          lineNumber: idx + 1,
          rawText: line.rawText ?? null,
          productName: line.productName.trim(),
          quantity: roundQuantity(line.quantity ?? 1).toNumber(),
          unit: line.unit ?? Unit.PIECE,
          unitPrice:
            line.unitPrice !== null && line.unitPrice !== undefined
              ? new Decimal(line.unitPrice).toDecimalPlaces(2).toNumber()
              : null,
          totalPrice:
            line.totalPrice !== null && line.totalPrice !== undefined
              ? new Decimal(line.totalPrice).toDecimalPlaces(2).toNumber()
              : null,
          matchedItemId: line.matchedItemId ?? null,
          expiryAt: line.expiryAt ? new Date(line.expiryAt) : null,
          included: line.included ?? true,
        })),
      });

      return tx.receiptImport.findUnique({
        where: { id: receiptId },
        include: {
          lines: {
            include: {
              matchedItem: {
                select: { id: true, name: true, defaultUnit: true },
              },
            },
            orderBy: { lineNumber: 'asc' },
          },
        },
      });
    });
  }

  async confirmReceipt(
    householdId: string,
    userId: string,
    receiptId: string,
    dto: ConfirmReceiptDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const receipt = await tx.receiptImport.findFirst({
        where: { id: receiptId, householdId },
        include: {
          lines: {
            include: { matchedItem: true },
            orderBy: { lineNumber: 'asc' },
          },
        },
      });

      if (!receipt) {
        throw new NotFoundException('Receipt import not found');
      }
      if (receipt.confirmationStatus !== ReceiptConfirmationStatus.DRAFT) {
        throw new ConflictException(
          `Receipt has already been ${receipt.confirmationStatus.toLowerCase()}`,
        );
      }

      const targetStoreId = dto.storeId ?? receipt.storeId;
      if (targetStoreId) {
        const store = await tx.store.findFirst({
          where: { id: targetStoreId, householdId },
        });
        if (!store) {
          throw new NotFoundException('Store not found in this household');
        }
      }

      const includedLines = receipt.lines.filter((l) => l.included);
      if (includedLines.length === 0) {
        throw new BadRequestException(
          'Cannot confirm receipt with zero included lines',
        );
      }

      // Atomically claim confirmation status to prevent concurrent double imports
      const claimed = await tx.receiptImport.updateMany({
        where: {
          id: receiptId,
          confirmationStatus: ReceiptConfirmationStatus.DRAFT,
        },
        data: {
          confirmationStatus: ReceiptConfirmationStatus.CONFIRMED,
          storeId: targetStoreId ?? null,
          confirmedById: userId,
          confirmedAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Receipt was already confirmed');
      }

      const now = new Date();
      const boughtAt = receipt.receiptDate ?? now;
      const createdLots = [];
      let priceHistoryCreated = 0;

      for (const line of includedLines) {
        let item = line.matchedItem;
        if (!item && dto.createMissingItems) {
          item = await tx.item.create({
            data: {
              householdId,
              name: line.productName.trim(),
              category: 'Uncategorized',
              defaultUnit: line.unit,
            },
          });

          await tx.receiptLine.update({
            where: { id: line.id },
            data: { matchedItemId: item.id },
          });
        }

        if (!item) {
          throw new BadRequestException(
            `Receipt line #${line.lineNumber} ("${line.productName}") is not matched to an inventory item. Match it, exclude it, or pass createMissingItems=true.`,
          );
        }

        if (!areUnitsCompatible(line.unit, item.defaultUnit)) {
          throw new UnprocessableEntityException(
            `Receipt line #${line.lineNumber} unit (${line.unit}) is incompatible with item "${item.name}" unit (${item.defaultUnit})`,
          );
        }

        const effectiveUnitPrice =
          line.unitPrice !== null
            ? toDecimal(line.unitPrice)
            : line.totalPrice !== null && toDecimal(line.quantity).gt(0)
              ? toDecimal(line.totalPrice).div(toDecimal(line.quantity))
              : null;

        const expiryAt =
          line.expiryAt ??
          (item.shelfLifeDays
            ? new Date(boughtAt.getTime() + item.shelfLifeDays * 24 * 60 * 60 * 1000)
            : null);

        const lot = await tx.inventoryLot.create({
          data: {
            itemId: item.id,
            storeId: targetStoreId ?? null,
            quantity: roundQuantity(toDecimal(line.quantity)).toNumber(),
            consumedQty: 0,
            unit: line.unit,
            unitPrice: effectiveUnitPrice
              ? effectiveUnitPrice.toDecimalPlaces(2).toNumber()
              : null,
            boughtAt,
            expiryAt,
            notes: `Imported from receipt ${receipt.id}`,
          },
        });
        createdLots.push(lot);

        const normalizedQty = convertQuantity(
          toDecimal(line.quantity),
          line.unit,
          item.defaultUnit,
        );
        await tx.consumptionLog.create({
          data: {
            householdId,
            itemId: item.id,
            lotId: lot.id,
            userId,
            type: ConsumptionType.PURCHASE,
            quantity: roundQuantity(toDecimal(line.quantity)).toNumber(),
            unit: line.unit,
            normalizedQuantity: normalizedQty.toDecimalPlaces(6).toNumber(),
            reason: `Receipt import #${receipt.id.slice(0, 8)}`,
            recordedAt: boughtAt,
          },
        });

        if (targetStoreId && (line.totalPrice !== null || line.unitPrice !== null)) {
          const observedPrice = line.totalPrice
            ? toDecimal(line.totalPrice)
            : toDecimal(line.unitPrice).mul(toDecimal(line.quantity));

          await tx.priceHistory.create({
            data: {
              householdId,
              itemId: item.id,
              storeId: targetStoreId,
              price: observedPrice.toDecimalPlaces(2).toNumber(),
              unit: line.unit,
              quantity: roundQuantity(toDecimal(line.quantity)).toNumber(),
              currency: receipt.currency,
              source: 'RECEIPT',
              recordedAt: boughtAt,
            },
          });
          priceHistoryCreated += 1;
        }
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'RECEIPT_CONFIRMED',
          entityType: 'ReceiptImport',
          entityId: receiptId,
          metadata: {
            createdLotsCount: createdLots.length,
            priceHistoryCreated,
            storeId: targetStoreId ?? null,
          },
        },
        tx,
      );

      return {
        receiptId,
        confirmationStatus: ReceiptConfirmationStatus.CONFIRMED,
        createdLotsCount: createdLots.length,
        priceHistoryCreated,
        lots: createdLots,
      };
    });

    emitHouseholdEvent(householdId, 'receipt.confirmed', {
      entity: 'ReceiptImport',
      entityId: receiptId,
      data: { createdLotsCount: result.createdLotsCount },
    });
    for (const lot of result.lots) {
      emitHouseholdEvent(householdId, 'inventory.lot.created', {
        entity: 'InventoryLot',
        entityId: lot.id,
        data: { itemId: lot.itemId },
      });
    }
    return result;
  }
}

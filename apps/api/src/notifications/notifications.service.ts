import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../common/dto/pagination.dto';
import { InventoryCalculationService } from '../inventory/inventory-calculation.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import {
  NotificationQueryDto,
  UpdateNotificationPreferencesDto,
} from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculationService: InventoryCalculationService,
    private readonly queueService: QueueService,
  ) {}

  async list(
    householdId: string,
    userId: string,
    query: NotificationQueryDto,
  ) {
    const where: Prisma.NotificationWhereInput = {
      householdId,
      OR: [{ userId: null }, { userId }],
      ...(query.unreadOnly ? { readAt: null } : {}),
      ...(query.type ? { type: query.type } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.notification.count({ where }),
    ]);

    return buildPaginatedResponse(items, total, query.page, query.limit);
  }

  async markRead(householdId: string, userId: string, notificationId: string) {
    const notif = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        householdId,
        OR: [{ userId: null }, { userId }],
      },
    });
    if (!notif) {
      throw new NotFoundException('Notification not found');
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: notif.readAt ?? new Date() },
    });
  }

  async markAllRead(householdId: string, userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: {
        householdId,
        OR: [{ userId: null }, { userId }],
        readAt: null,
      },
      data: { readAt: new Date() },
    });

    return { markedRead: result.count };
  }

  async getPreferences(householdId: string, userId: string) {
    return this.prisma.notificationPreference.upsert({
      where: { userId_householdId: { userId, householdId } },
      create: {
        userId,
        householdId,
      },
      update: {},
    });
  }

  async updatePreferences(
    householdId: string,
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ) {
    return this.prisma.notificationPreference.upsert({
      where: { userId_householdId: { userId, householdId } },
      create: {
        userId,
        householdId,
        ...dto,
      },
      update: { ...dto },
    });
  }

  async evaluateAndGenerate(householdId: string, userId: string) {
    const now = new Date();
    const dateKey = now.toISOString().slice(0, 10);

    const [prefs, expiryBuckets, lowStock, predictions] = await Promise.all([
      this.getPreferences(householdId, userId),
      this.calculationService.computeExpiryBuckets(householdId, now),
      this.calculationService.computeLowStockSuggestions(householdId, now),
      this.calculationService.computeRestockPredictions(householdId, 30, 7, now),
    ]);

    const candidates: Array<{
      type: NotificationType;
      title: string;
      message: string;
      dedupeKey: string;
      metadata: Prisma.InputJsonValue;
    }> = [];

    if (prefs.expiryAlertsEnabled) {
      const expiringLots = [
        ...expiryBuckets.expired,
        ...expiryBuckets.within1Day,
        ...(prefs.expiryDaysAhead >= 3 ? expiryBuckets.within3Days : []),
        ...(prefs.expiryDaysAhead >= 7 ? expiryBuckets.within7Days : []),
      ];

      for (const lot of expiringLots) {
        const isExpired = lot.daysUntilExpiry <= 0;
        candidates.push({
          type: NotificationType.EXPIRY_ALERT,
          title: isExpired
            ? `Expired: ${lot.itemName}`
            : `Expiring soon: ${lot.itemName}`,
          message: isExpired
            ? `${lot.remainingQty} ${lot.unit} of ${lot.itemName} has expired.`
            : `${lot.remainingQty} ${lot.unit} of ${lot.itemName} expires in ${Math.max(0, lot.daysUntilExpiry)} days.`,
          dedupeKey: `EXPIRY:${lot.lotId}:${dateKey}`,
          metadata: { lotId: lot.lotId, itemId: lot.itemId, daysUntilExpiry: lot.daysUntilExpiry },
        });
      }
    }

    if (prefs.lowStockEnabled) {
      for (const item of lowStock) {
        candidates.push({
          type: NotificationType.LOW_STOCK,
          title: `Low stock: ${item.name}`,
          message: `${item.name} is at ${item.usableStock} ${item.defaultUnit} (min ${item.minStockQty}). Suggested restock: ${item.recommendedRestockQty} ${item.defaultUnit}.`,
          dedupeKey: `LOW_STOCK:${item.itemId}:${dateKey}`,
          metadata: {
            itemId: item.itemId,
            usableStock: item.usableStock,
            recommendedRestockQty: item.recommendedRestockQty,
          },
        });
      }
    }

    if (prefs.restockSuggestionsEnabled) {
      for (const pred of predictions) {
        if (
          pred.estimatedDaysRemaining !== null &&
          pred.estimatedDaysRemaining <= 3 &&
          pred.suggestedQuantity > 0
        ) {
          candidates.push({
            type: NotificationType.RESTOCK_SUGGESTION,
            title: `Restock soon: ${pred.itemName}`,
            message: `At current consumption (${pred.averageDailyConsumption} ${pred.unit}/day), ${pred.itemName} may run out in ${pred.estimatedDaysRemaining} days.`,
            dedupeKey: `RESTOCK:${pred.itemId}:${dateKey}`,
            metadata: {
              itemId: pred.itemId,
              estimatedDaysRemaining: pred.estimatedDaysRemaining,
              suggestedQuantity: pred.suggestedQuantity,
            },
          });
        }
      }
    }

    if (prefs.dailyDigestEnabled && candidates.length > 0) {
      candidates.push({
        type: NotificationType.DAILY_DIGEST,
        title: `Daily Kitchen Digest (${dateKey})`,
        message: `${lowStock.length} low-stock item(s) and ${expiryBuckets.within3Days.length + expiryBuckets.within1Day.length + expiryBuckets.expired.length} urgent expiry lot(s).`,
        dedupeKey: `DIGEST:${dateKey}`,
        metadata: {
          lowStockCount: lowStock.length,
          expiredCount: expiryBuckets.expired.length,
          within3DaysCount: expiryBuckets.within3Days.length,
        },
      });
    }

    let createdCount = 0;
    for (const c of candidates) {
      try {
        await this.prisma.notification.create({
          data: {
            householdId,
            type: c.type,
            title: c.title,
            message: c.message,
            dedupeKey: c.dedupeKey,
            metadata: c.metadata,
          },
        });
        createdCount += 1;
      } catch (err) {
        // Ignore P2002 duplicate dedupeKey safely
        if (
          !(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        ) {
          throw err;
        }
      }
    }

    const queueJob = await this.queueService.enqueueJob(
      'notifications',
      'evaluate',
      { householdId, createdCount, evaluatedAt: now.toISOString() },
    );

    return {
      evaluatedAt: now.toISOString(),
      candidateCount: candidates.length,
      createdCount,
      queueJob,
    };
  }
}

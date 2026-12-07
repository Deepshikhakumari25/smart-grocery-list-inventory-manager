import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../common/dto/pagination.dto';
import { InventoryCalculationService } from '../inventory/inventory-calculation.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { emitHouseholdEvent } from '../realtime/realtime.events';
import {
  NotificationQueryDto,
  RegisterPushSubscriptionDto,
  RemovePushSubscriptionDto,
  UpdateNotificationPreferencesDto,
} from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculationService: InventoryCalculationService,
    private readonly queueService: QueueService,
    private readonly configService: ConfigService,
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

    emitHouseholdEvent(householdId, 'notifications.read', {
      data: { markedRead: result.count },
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

  /** Current hour (0-23) in an IANA timezone; falls back to UTC on bad tz. */
  private localHourInTimezone(timezone: string, date: Date): number {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: 'numeric',
        hour12: false,
      }).formatToParts(date);
      const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
      return Number.isFinite(hour) ? hour % 24 : date.getUTCHours();
    } catch {
      return date.getUTCHours();
    }
  }

  async evaluateAndGenerate(
    householdId: string,
    userId: string,
    options: { scheduled?: boolean } = {},
  ) {
    const now = new Date();
    const dateKey = now.toISOString().slice(0, 10);

    // For scheduled runs, resolve the household timezone once so the daily
    // digest is only generated at the user's configured local hour.
    let householdTimezone = 'UTC';
    let digestDue = true;
    if (options.scheduled) {
      const household = await this.prisma.household.findUnique({
        where: { id: householdId },
        select: { timezone: true },
      });
      householdTimezone = household?.timezone ?? 'UTC';
    }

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

    if (options.scheduled && prefs.dailyDigestEnabled) {
      digestDue =
        this.localHourInTimezone(householdTimezone, now) === prefs.digestHourUtc;
    }

    if (prefs.dailyDigestEnabled && digestDue && candidates.length > 0) {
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
    const createdIds: string[] = [];
    for (const c of candidates) {
      try {
        const created = await this.prisma.notification.create({
          data: {
            householdId,
            type: c.type,
            title: c.title,
            message: c.message,
            dedupeKey: c.dedupeKey,
            metadata: c.metadata,
          },
          select: { id: true },
        });
        createdCount += 1;
        createdIds.push(created.id);
      } catch (err) {
        // Ignore P2002 duplicate dedupeKey safely
        if (
          !(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        ) {
          throw err;
        }
      }
    }

    if (createdCount > 0) {
      emitHouseholdEvent(householdId, 'notifications.generated', {
        data: { createdCount, evaluatedAt: now.toISOString() },
      });
    }

    // Enqueue channel delivery (email/push/in-app audit). When Redis is down
    // QueueService routes this to the in-process worker via local fallback.
    const queueJob =
      createdIds.length > 0
        ? await this.queueService.enqueueJob('notifications', 'deliver', {
            notificationIds: createdIds,
          })
        : null;

    return {
      evaluatedAt: now.toISOString(),
      candidateCount: candidates.length,
      createdCount,
      createdIds,
      queueJob,
    };
  }

  // ------------------------------------------------------------------
  // Web Push subscriptions
  // ------------------------------------------------------------------

  getVapidPublicKey(): { enabled: boolean; publicKey: string | null } {
    const publicKey = this.configService.get<string>('vapid.publicKey');
    const privateKey = this.configService.get<string>('vapid.privateKey');
    return {
      enabled: Boolean(publicKey && privateKey),
      publicKey: publicKey ?? null,
    };
  }

  async registerPushSubscription(
    householdId: string,
    userId: string,
    dto: RegisterPushSubscriptionDto,
  ) {
    const sub = await this.prisma.pushSubscription.upsert({
      where: {
        userId_endpoint: { userId, endpoint: dto.endpoint },
      },
      create: {
        userId,
        householdId,
        endpoint: dto.endpoint,
        p256dh: dto.p256dh,
        auth: dto.auth,
        userAgent: dto.userAgent,
      },
      update: {
        householdId,
        p256dh: dto.p256dh,
        auth: dto.auth,
        userAgent: dto.userAgent,
      },
    });
    return { id: sub.id, registered: true };
  }

  async removePushSubscription(
    householdId: string,
    userId: string,
    dto: RemovePushSubscriptionDto,
  ) {
    const result = await this.prisma.pushSubscription.deleteMany({
      where: {
        userId,
        householdId,
        ...(dto.endpoint ? { endpoint: dto.endpoint } : {}),
      },
    });
    return { removed: result.count };
  }
}

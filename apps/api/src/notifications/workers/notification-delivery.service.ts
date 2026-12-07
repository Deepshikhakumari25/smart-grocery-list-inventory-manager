import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailAdapter } from './email.adapter';
import { PushAdapter } from './push.adapter';

export type DeliveryChannel = 'IN_APP' | 'EMAIL' | 'PUSH';
export type DeliveryStatus = 'PENDING' | 'DELIVERED' | 'FAILED' | 'SKIPPED';

export interface DeliverySummary {
  notificationId: string;
  attempted: number;
  delivered: number;
  skipped: number;
  failed: number;
}

const MAX_ERROR_LEN = 300;

/**
 * Delivers persisted notifications over configured channels.
 *
 * Idempotency: every attempt is recorded in `notification_deliveries` with a
 * unique `idempotencyKey` of `${notificationId}:${userId}:${channel}`. A
 * DELIVERED row short-circuits future attempts; P2002 races are tolerated.
 *
 * Channels:
 *  - IN_APP: the notification row itself is the delivery — recorded DELIVERED.
 *  - EMAIL: requires user pref `emailEnabled` AND SMTP configuration.
 *  - PUSH: requires user pref `pushEnabled` AND VAPID configuration AND at
 *    least one registered PushSubscription.
 *
 * Failures throw so BullMQ applies its retry/backoff policy; per-recipient
 * failures are recorded on the delivery row and do not abort the batch.
 */
@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailAdapter: EmailAdapter,
    private readonly pushAdapter: PushAdapter,
  ) {}

  /** Deliver a batch of notifications. Safe to re-run (idempotent). */
  async deliverNotifications(notificationIds: string[]): Promise<DeliverySummary[]> {
    const summaries: DeliverySummary[] = [];
    for (const notificationId of notificationIds) {
      summaries.push(await this.deliverOne(notificationId));
    }
    return summaries;
  }

  private async deliverOne(notificationId: string): Promise<DeliverySummary> {
    const summary: DeliverySummary = {
      notificationId,
      attempted: 0,
      delivered: 0,
      skipped: 0,
      failed: 0,
    };

    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
      select: {
        id: true,
        householdId: true,
        userId: true,
        title: true,
        message: true,
        type: true,
      },
    });
    if (!notification) {
      this.logger.warn(`Delivery skipped: notification ${notificationId} not found`);
      return summary;
    }

    // Recipients: household-wide notifications (userId null) go to every member;
    // user-targeted ones go only to that user.
    const members = await this.prisma.householdMember.findMany({
      where: {
        householdId: notification.householdId,
        ...(notification.userId ? { userId: notification.userId } : {}),
      },
      select: { userId: true },
    });

    for (const { userId } of members) {
      const [user, pref] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, email: true, name: true },
        }),
        this.prisma.notificationPreference.findUnique({
          where: { userId_householdId: { userId, householdId: notification.householdId } },
        }),
      ]);
      if (!user) continue;

      const channels: DeliveryChannel[] = ['IN_APP'];
      if (pref?.emailEnabled) channels.push('EMAIL');
      if (pref?.pushEnabled) channels.push('PUSH');

      for (const channel of channels) {
        summary.attempted += 1;
        const outcome = await this.deliverToChannel(
          notification,
          userId,
          user.email,
          channel,
        );
        if (outcome === 'DELIVERED') summary.delivered += 1;
        else if (outcome === 'SKIPPED') summary.skipped += 1;
        else summary.failed += 1;
      }
    }

    this.logger.log(
      `Delivery ${notificationId}: attempted=${summary.attempted} ` +
        `delivered=${summary.delivered} skipped=${summary.skipped} failed=${summary.failed}`,
    );
    return summary;
  }

  /**
   * Attempt one channel for one recipient. Returns the final status.
   * Throws only for transient infra errors that should retry the whole job —
   * per-message provider errors are recorded as FAILED on the delivery row.
   */
  private async deliverToChannel(
    notification: { id: string; householdId: string; title: string; message: string },
    userId: string,
    email: string,
    channel: DeliveryChannel,
  ): Promise<DeliveryStatus> {
    const idempotencyKey = `${notification.id}:${userId}:${channel}`;

    // Fast path: already delivered — never send twice.
    const existing = await this.prisma.notificationDelivery.findUnique({
      where: { idempotencyKey },
      select: { status: true },
    });
    if (existing?.status === 'DELIVERED') return 'DELIVERED';

    // Create-or-get the delivery row (P2002 race → re-read).
    let deliveryId: string;
    try {
      const row = await this.prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          userId,
          channel,
          status: 'PENDING',
          idempotencyKey,
        },
        select: { id: true },
      });
      deliveryId = row.id;
    } catch {
      const row = await this.prisma.notificationDelivery.findUnique({
        where: { idempotencyKey },
        select: { id: true, status: true },
      });
      if (!row) throw new Error('delivery row conflict');
      if (row.status === 'DELIVERED') return 'DELIVERED';
      deliveryId = row.id;
    }

    await this.prisma.notificationDelivery.update({
      where: { id: deliveryId },
      data: { attempts: { increment: 1 } },
    });

    let status: DeliveryStatus;
    let errorText: string | null = null;
    let deliveredAt: Date | null = null;

    try {
      if (channel === 'IN_APP') {
        // The Notification row itself is the in-app delivery surface.
        status = 'DELIVERED';
        deliveredAt = new Date();
      } else if (channel === 'EMAIL') {
        const result = await this.emailAdapter.send({
          to: email,
          subject: notification.title,
          text: notification.message,
        });
        if (result.delivered) {
          status = 'DELIVERED';
          deliveredAt = new Date();
        } else {
          status = 'SKIPPED';
          errorText = result.reason ?? 'email_not_delivered';
        }
      } else {
        const result = await this.pushAdapter.sendToUser(userId, notification.householdId, {
          title: notification.title,
          body: notification.message,
          url: '/notifications',
        });
        if (result.delivered > 0) {
          status = 'DELIVERED';
          deliveredAt = new Date();
        } else {
          status = 'SKIPPED';
          errorText = result.reason ?? 'push_not_delivered';
        }
      }
    } catch (err) {
      status = 'FAILED';
      // Sanitize: provider errors can contain endpoints/addresses.
      const raw = err instanceof Error ? err.message : String(err);
      errorText = raw.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').slice(0, MAX_ERROR_LEN);
    }

    await this.prisma.notificationDelivery.update({
      where: { id: deliveryId },
      data: {
        status,
        lastError: errorText,
        deliveredAt,
      },
    });

    return status;
  }

  /**
   * Deliver all notifications created for a household since `since`.
   * Used by the scheduled sweep as a safety net for missed delivery jobs.
   */
  async deliverPendingForHousehold(
    householdId: string,
    since: Date,
  ): Promise<DeliverySummary[]> {
    const pending = await this.prisma.notification.findMany({
      where: {
        householdId,
        createdAt: { gte: since },
        deliveries: { none: { channel: 'IN_APP', status: 'DELIVERED' } },
      },
      select: { id: true },
      take: 200,
    });
    return this.deliverNotifications(pending.map((n) => n.id));
  }
}

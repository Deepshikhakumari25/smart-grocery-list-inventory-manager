import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import webpush from 'web-push';

export interface PushSubscriptionTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushResult {
  delivered: number;
  failed: number;
  reason?: string;
}

/**
 * Web Push adapter using VAPID. Disabled unless VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY are configured — subscriptions are never fabricated and
 * delivery is only reported when the push service accepts the message.
 */
@Injectable()
export class PushAdapter {
  private readonly logger = new Logger(PushAdapter.name);
  readonly enabled: boolean;
  readonly disabledReason?: string;
  readonly publicKey?: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const vapid = this.configService.get<{
      publicKey?: string;
      privateKey?: string;
      subject: string;
    }>('vapid') ?? { subject: 'mailto:admin@localhost' };

    this.publicKey = vapid.publicKey;

    if (!vapid.publicKey || !vapid.privateKey) {
      this.enabled = false;
      this.disabledReason = 'VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY not configured';
      this.logger.warn(`Push delivery disabled: ${this.disabledReason}`);
      return;
    }

    try {
      webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
      this.enabled = true;
      this.logger.log('Web Push adapter configured (VAPID)');
    } catch (err) {
      this.enabled = false;
      this.disabledReason = `VAPID init failed: ${
        err instanceof Error ? err.message : String(err)
      }`;
      this.logger.warn(`Push delivery disabled: ${this.disabledReason}`);
    }
  }

  /**
   * Send a notification to all of a user's push subscriptions for a household.
   * Stale subscriptions (404/410) are removed. Returns aggregate counts only —
   * endpoints are never logged.
   */
  async sendToUser(
    userId: string,
    householdId: string,
    payload: { title: string; body: string; url?: string },
  ): Promise<PushResult> {
    if (!this.enabled) {
      return { delivered: 0, failed: 0, reason: this.disabledReason ?? 'push_disabled' };
    }

    const subs = await this.prisma.pushSubscription.findMany({
      where: { userId, householdId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });

    if (subs.length === 0) {
      return { delivered: 0, failed: 0, reason: 'no_push_subscriptions' };
    }

    const body = JSON.stringify(payload);
    let delivered = 0;
    let failed = 0;
    const staleIds: string[] = [];

    await Promise.all(
      subs.map(async (sub: PushSubscriptionTarget) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            body,
            { TTL: 60 * 60 },
          );
          delivered += 1;
        } catch (err) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
          } else {
            failed += 1;
            this.logger.warn(
              `Push send failed (status=${statusCode ?? 'unknown'})`,
            );
          }
        }
      }),
    );

    if (staleIds.length > 0) {
      await this.prisma.pushSubscription.deleteMany({
        where: { id: { in: staleIds } },
      });
    }

    return { delivered, failed };
  }
}

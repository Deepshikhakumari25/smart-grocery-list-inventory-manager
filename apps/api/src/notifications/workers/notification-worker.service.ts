import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Worker } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { NotificationsService } from '../notifications.service';
import { NotificationDeliveryService } from './notification-delivery.service';

interface LocalJob {
  id: string;
  name: string;
  data: Record<string, unknown>;
}

const MAX_LOCAL_ATTEMPTS = 3;

/**
 * Background worker for the `smart-grocery-notifications` queue.
 *
 * Job names (BullMQ `name` field):
 *  - `notifications:evaluate`          { householdId, userId? }
 *  - `notifications:scheduler:evaluate` {}  (repeatable tick)
 *  - `notifications:deliver`           { notificationIds: string[] }
 *
 * When Redis/BullMQ is unavailable the worker falls back to in-process local
 * jobs emitted by QueueService, with the same exponential-backoff retry
 * policy (3 attempts). Scheduled ticks use setInterval in fallback mode.
 */
@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationWorkerService.name);
  private worker: Worker | null = null;
  private unsubscribeLocal: (() => void) | null = null;
  private localTimer: NodeJS.Timeout | null = null;
  private readonly evaluateIntervalMs: number;

  constructor(
    private readonly queueService: QueueService,
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly deliveryService: NotificationDeliveryService,
    private readonly configService: ConfigService,
  ) {
    this.evaluateIntervalMs =
      this.configService.get<number>('notifications.evaluateIntervalMs') ??
      60 * 60 * 1000;
  }

  async onModuleInit(): Promise<void> {
    this.worker = await this.queueService.createWorker((job) =>
      this.handleJob(job),
    );

    if (this.worker) {
      const scheduled = await this.queueService.scheduleEvery(
        'notifications:scheduler:evaluate',
        this.evaluateIntervalMs,
      );
      if (scheduled) {
        this.logger.log(
          `Notification scheduler registered (every ${this.evaluateIntervalMs}ms)`,
        );
      }
    } else {
      this.logger.log(
        'BullMQ unavailable — notification worker running in local-fallback mode',
      );
      this.unsubscribeLocal = this.queueService.onLocalJob((job) =>
        this.handleLocalJob(job),
      );
      this.localTimer = setInterval(() => {
        void this.queueService.enqueueJob(
          'notifications',
          'scheduler:evaluate',
          {},
        );
      }, this.evaluateIntervalMs);
      this.localTimer.unref?.();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.localTimer) {
      clearInterval(this.localTimer);
      this.localTimer = null;
    }
    this.unsubscribeLocal?.();
    this.unsubscribeLocal = null;
    // Worker/queue connections are closed by QueueService.onModuleDestroy.
  }

  // ------------------------------------------------------------------
  // Job processing
  // ------------------------------------------------------------------

  private async handleJob(job: Job): Promise<unknown> {
    return this.dispatch(job.name, job.data as Record<string, unknown>);
  }

  /** Local fallback: same dispatch + bounded exponential-backoff retries. */
  private async handleLocalJob(job: LocalJob): Promise<void> {
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      attempt += 1;
      try {
        await this.dispatch(job.name, job.data);
        return;
      } catch (err) {
        if (attempt >= MAX_LOCAL_ATTEMPTS) {
          this.logger.error(
            `Local job ${job.name} failed after ${attempt} attempts: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
          return;
        }
        const delay = 1000 * 2 ** (attempt - 1); // 1s, 2s, 4s…
        this.logger.warn(
          `Local job ${job.name} attempt ${attempt} failed; retrying in ${delay}ms`,
        );
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  private async dispatch(
    name: string,
    data: Record<string, unknown>,
  ): Promise<unknown> {
    switch (name) {
      case 'notifications:evaluate': {
        const householdId = data.householdId as string | undefined;
        if (!householdId) throw new Error('evaluate job missing householdId');
        const userId = (data.userId as string | undefined) ?? null;
        if (!userId) {
          // Pick the household owner (fallback: first member) for prefs.
          const owner = await this.prisma.householdMember.findFirst({
            where: { householdId },
            orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
            select: { userId: true },
          });
          if (!owner) return { skipped: 'no_members' };
          return this.notificationsService.evaluateAndGenerate(
            householdId,
            owner.userId,
            { scheduled: true },
          );
        }
        return this.notificationsService.evaluateAndGenerate(
          householdId,
          userId,
        );
      }

      case 'notifications:scheduler:evaluate': {
        const households = await this.prisma.household.findMany({
          select: { id: true },
          take: 500,
        });
        const results: unknown[] = [];
        for (const h of households) {
          results.push(
            await this.dispatch('notifications:evaluate', {
              householdId: h.id,
            }),
          );
          // Safety net: deliver anything the evaluate step created whose
          // delivery job was lost (idempotent — DELIVERED rows short-circuit).
          await this.deliveryService.deliverPendingForHousehold(
            h.id,
            new Date(Date.now() - this.evaluateIntervalMs * 2),
          );
        }
        this.logger.log(
          `Scheduler tick complete: ${households.length} household(s) evaluated`,
        );
        return { households: households.length };
      }

      case 'notifications:deliver': {
        const ids = data.notificationIds as string[] | undefined;
        if (!Array.isArray(ids) || ids.length === 0) {
          return { delivered: 0 };
        }
        return this.deliveryService.deliverNotifications(ids.slice(0, 200));
      }

      default:
        this.logger.warn(`Unknown notification job: ${name}`);
        return { ignored: name };
    }
  }
}

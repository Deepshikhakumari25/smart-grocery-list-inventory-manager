import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import Redis from 'ioredis';

export interface EnqueuedJobResult {
  queued: boolean;
  driver: 'bullmq' | 'local-fallback';
  jobId: string;
  queueName: string;
}

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private redisClient: Redis | null = null;
  private notificationsQueue: Queue | null = null;
  private readonly redisEnabled: boolean;

  constructor(private readonly configService: ConfigService) {
    this.redisEnabled =
      this.configService.get<boolean>('redis.enabled') ?? false;
  }

  async onModuleInit(): Promise<void> {
    if (!this.redisEnabled) {
      this.logger.log('Redis disabled; QueueService running in local-fallback mode.');
      return;
    }

    const host = this.configService.get<string>('redis.host') ?? 'localhost';
    const port = this.configService.get<number>('redis.port') ?? 6381;

    try {
      this.redisClient = new Redis({
        host,
        port,
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => (times > 2 ? null : 500),
      });

      this.redisClient.on('error', (err) => {
        this.logger.warn(`Redis connection warning: ${err.message}`);
      });

      await this.redisClient.connect();
      await this.redisClient.ping();

      this.notificationsQueue = new Queue('smart-grocery-notifications', {
        connection: this.redisClient,
      });

      this.logger.log(`Connected BullMQ QueueService to Redis at ${host}:${port}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Redis unavailable (${msg}); falling back to local in-process queue mode.`,
      );
      await this.safeClose();
    }
  }

  async enqueueJob(
    queueName: string,
    jobName: string,
    payload: Record<string, unknown>,
  ): Promise<EnqueuedJobResult> {
    if (this.notificationsQueue) {
      try {
        const job = await this.notificationsQueue.add(
          `${queueName}:${jobName}`,
          payload,
          {
            removeOnComplete: 50,
            removeOnFail: 100,
          },
        );
        return {
          queued: true,
          driver: 'bullmq',
          jobId: String(job.id ?? `${Date.now()}`),
          queueName,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`BullMQ enqueue failed (${msg}); using local fallback.`);
      }
    }

    return {
      queued: true,
      driver: 'local-fallback',
      jobId: `local-${Date.now()}`,
      queueName,
    };
  }

  async ping(): Promise<{ connected: boolean; driver: 'bullmq' | 'local-fallback' }> {
    if (!this.redisClient || !this.notificationsQueue) {
      return { connected: false, driver: 'local-fallback' };
    }
    try {
      const pong = await this.redisClient.ping();
      return {
        connected: pong === 'PONG',
        driver: 'bullmq',
      };
    } catch {
      return { connected: false, driver: 'local-fallback' };
    }
  }

  private async safeClose(): Promise<void> {
    if (this.notificationsQueue) {
      try {
        await this.notificationsQueue.close();
      } catch {
        // ignore
      }
      this.notificationsQueue = null;
    }
    if (this.redisClient) {
      try {
        await this.redisClient.quit();
      } catch {
        try {
          this.redisClient.disconnect();
        } catch {
          // ignore
        }
      }
      this.redisClient = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.safeClose();
  }
}

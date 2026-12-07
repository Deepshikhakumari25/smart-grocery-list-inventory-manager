import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, Processor } from 'bullmq';
import { EventEmitter } from 'events';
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
  private workerClient: Redis | null = null;
  private notificationsQueue: Queue | null = null;
  private readonly workers: Worker[] = [];
  private readonly localJobEmitter = new EventEmitter();
  private readonly redisEnabled: boolean;
  private redisHost = 'localhost';
  private redisPort = 6381;

  constructor(private readonly configService: ConfigService) {
    this.redisEnabled =
      this.configService.get<boolean>('redis.enabled') ?? false;
  }

  async onModuleInit(): Promise<void> {
    if (!this.redisEnabled) {
      this.logger.log('Redis disabled; QueueService running in local-fallback mode.');
      return;
    }

    this.redisHost = this.configService.get<string>('redis.host') ?? 'localhost';
    this.redisPort = this.configService.get<number>('redis.port') ?? 6381;

    try {
      this.redisClient = new Redis({
        host: this.redisHost,
        port: this.redisPort,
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

      this.logger.log(
        `Connected BullMQ QueueService to Redis at ${this.redisHost}:${this.redisPort}`,
      );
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
    const fullJobName = `${queueName}:${jobName}`;
    if (this.notificationsQueue) {
      try {
        const job = await this.notificationsQueue.add(
          fullJobName,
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

    // Local fallback: hand the job to in-process listeners (e.g. the
    // notification worker running without Redis) so behavior stays consistent.
    const jobId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.localJobEmitter.emit('job', {
      id: jobId,
      name: fullJobName,
      data: payload,
    });

    return {
      queued: true,
      driver: 'local-fallback',
      jobId,
      queueName,
    };
  }

  /**
   * Register a handler for jobs enqueued while Redis/BullMQ is unavailable.
   * Returns an unsubscribe function.
   */
  onLocalJob(
    handler: (job: { id: string; name: string; data: Record<string, unknown> }) => void,
  ): () => void {
    this.localJobEmitter.on('job', handler);
    return () => this.localJobEmitter.off('job', handler);
  }

  /** True when the BullMQ queue is connected and usable. */
  get queueAvailable(): boolean {
    return this.notificationsQueue !== null;
  }

  /**
   * Create a BullMQ Worker bound to the notifications queue using a dedicated
   * blocking Redis connection. Returns null when Redis is unavailable —
   * callers should fall back to onLocalJob().
   */
  async createWorker(
    processor: Processor,
    opts: { concurrency?: number; attempts?: number } = {},
  ): Promise<Worker | null> {
    if (!this.notificationsQueue) return null;
    try {
      this.workerClient = new Redis({
        host: this.redisHost,
        port: this.redisPort,
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        lazyConnect: true,
      });
      await this.workerClient.connect();
      const worker = new Worker('smart-grocery-notifications', processor, {
        connection: this.workerClient,
        concurrency: opts?.concurrency ?? 4,
      });
      worker.on('failed', (job, err) => {
        this.logger.warn(
          `Job ${job?.id ?? '?'} (${job?.name ?? '?'}) failed: ${err.message}`,
        );
      });
      worker.on('error', (err) => {
        this.logger.warn(`Worker error: ${err.message}`);
      });
      this.workers.push(worker);
      return worker;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`BullMQ worker unavailable (${msg}); local mode only.`);
      return null;
    }
  }

  /** Register (or refresh) a repeatable job on the notifications queue. */
  async scheduleEvery(
    jobName: string,
    everyMs: number,
    payload: Record<string, unknown> = {},
  ): Promise<boolean> {
    if (!this.notificationsQueue) return false;
    try {
      await this.notificationsQueue.add(jobName, payload, {
        repeat: { every: everyMs },
        removeOnComplete: 20,
        removeOnFail: 50,
      });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to schedule repeatable job ${jobName}: ${msg}`);
      return false;
    }
  }

  /** Expose queue counts for health/diagnostics. */
  async queueStats(): Promise<Record<string, unknown>> {
    if (!this.notificationsQueue) {
      return { driver: 'local-fallback', waiting: 0, active: 0, failed: 0 };
    }
    try {
      const counts = await this.notificationsQueue.getJobCounts(
        'waiting',
        'active',
        'failed',
        'delayed',
      );
      return { driver: 'bullmq', ...counts };
    } catch {
      return { driver: 'bullmq', error: 'stats unavailable' };
    }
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
    for (const worker of this.workers.splice(0)) {
      try {
        await worker.close();
      } catch {
        // ignore
      }
    }
    if (this.workerClient) {
      try {
        await this.workerClient.quit();
      } catch {
        this.workerClient.disconnect();
      }
      this.workerClient = null;
    }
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

import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from './common/decorators/public.decorator';
import { PrismaService } from './prisma/prisma.service';
import { QueueService } from './queue/queue.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Check API, PostgreSQL, and Redis/Queue health' })
  async check() {
    let dbOk = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }

    const queue = await this.queueService.ping();
    const queueStats = await this.queueService.queueStats();

    return {
      status: dbOk ? 'ok' : 'degraded',
      database: dbOk ? 'connected' : 'disconnected',
      queue: { ...queue, stats: queueStats },
      timestamp: new Date().toISOString(),
    };
  }
}

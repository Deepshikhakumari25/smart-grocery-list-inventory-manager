import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { RealtimeController } from './realtime.controller';
import { RealtimeService } from './realtime.service';
import { SseAuthGuard } from './sse-auth.guard';

@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [RealtimeController],
  providers: [RealtimeService, SseAuthGuard],
  exports: [RealtimeService],
})
export class RealtimeModule {}

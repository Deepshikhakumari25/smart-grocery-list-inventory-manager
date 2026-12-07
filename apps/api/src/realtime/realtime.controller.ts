import { Controller, Req, Sse, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { Public } from '../common/decorators/public.decorator';
import { RealtimeService } from './realtime.service';
import { SseAuthGuard, SseAuthContext } from './sse-auth.guard';

interface SseRequest {
  sseAuth?: SseAuthContext;
}

@ApiTags('Realtime')
@Controller('realtime')
export class RealtimeController {
  constructor(private readonly realtimeService: RealtimeService) {}

  @Public()
  @UseGuards(SseAuthGuard)
  @Sse('stream')
  @ApiOperation({
    summary:
      'Server-Sent Events stream for household realtime updates. ' +
      'Authenticate with ?token=<accessToken>&householdId=<id> (EventSource) ' +
      'or Authorization: Bearer header.',
  })
  stream(@Req() req: SseRequest): Observable<{ data: unknown }> {
    return this.realtimeService.stream(req.sseAuth!.householdId);
  }
}

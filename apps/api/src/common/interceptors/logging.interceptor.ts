import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const start = Date.now();
    const method = req.method;
    // Never log credential-bearing query params (e.g. ?token= on the SSE stream).
    const url = req.originalUrl.replace(/([?&](?:token|access_token|refresh_token|code|key)=)[^&]*/gi, '$1[redacted]');

    return next.handle().pipe(
      tap({
        next: () => {
          const durationMs = Date.now() - start;
          this.logger.log(
            JSON.stringify({
              method,
              url,
              statusCode: res.statusCode,
              durationMs,
            }),
          );
        },
        error: (err: unknown) => {
          const durationMs = Date.now() - start;
          const status =
            typeof err === 'object' &&
            err !== null &&
            'getStatus' in err &&
            typeof (err as { getStatus: () => number }).getStatus === 'function'
              ? (err as { getStatus: () => number }).getStatus()
              : 500;
          this.logger.warn(
            JSON.stringify({
              method,
              url,
              statusCode: status,
              durationMs,
            }),
          );
        },
      }),
    );
  }
}

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { interval, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  emitHouseholdEvent,
  REALTIME_BUS_EVENT,
  RealtimeEvent,
  realtimeBus,
} from './realtime.events';

export { emitHouseholdEvent };
export type { RealtimeEvent };

const HEARTBEAT_MS = 25_000;

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly listeners = new Map<string, Set<(e: RealtimeEvent) => void>>();
  private busHandler?: (event: RealtimeEvent) => void;

  onModuleInit(): void {
    this.busHandler = (event: RealtimeEvent) => this.fanout(event);
    realtimeBus.on(REALTIME_BUS_EVENT, this.busHandler);
    this.logger.log('Realtime SSE bus listening');
  }

  onModuleDestroy(): void {
    if (this.busHandler) {
      realtimeBus.off(REALTIME_BUS_EVENT, this.busHandler);
      this.busHandler = undefined;
    }
    this.listeners.clear();
  }

  /** Number of connected SSE clients (health/diagnostics + tests). */
  get subscriberCount(): number {
    let n = 0;
    for (const s of this.listeners.values()) n += s.size;
    return n;
  }

  private fanout(event: RealtimeEvent): void {
    const subs = this.listeners.get(event.householdId);
    if (!subs || subs.size === 0) return;
    for (const send of subs) {
      try {
        send(event);
      } catch (err) {
        this.logger.warn(
          `SSE send failed: ${err instanceof Error ? err.message : err}`,
        );
      }
    }
  }

  /**
   * Returns an Observable of SSE message payloads for one household.
   * Includes a periodic `ping` heartbeat so proxies/clients stay alive.
   * Unsubscribing removes the client listener.
   */
  stream(householdId: string): Observable<{ data: unknown }> {
    return new Observable((subscriber) => {
      const send = (event: RealtimeEvent) => {
        subscriber.next({ data: event });
      };

      let subs = this.listeners.get(householdId);
      if (!subs) {
        subs = new Set();
        this.listeners.set(householdId, subs);
      }
      subs.add(send);

      const heartbeat$ = interval(HEARTBEAT_MS).pipe(
        map(() => ({ data: { type: 'ping', at: new Date().toISOString() } })),
      );
      const innerSub = heartbeat$.subscribe(subscriber);

      // Re-emit any queued bus events? Events are live-only; clients reconcile
      // via REST on (re)connect — documented fallback behavior.

      return () => {
        innerSub.unsubscribe();
        subs.delete(send);
        if (subs.size === 0) this.listeners.delete(householdId);
      };
    });
  }
}

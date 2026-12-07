import { EventEmitter } from 'events';

/**
 * Lightweight in-process realtime bus.
 *
 * Domain services call `emitHouseholdEvent()` after successful writes.
 * The SSE gateway (RealtimeService) fans events out to connected clients
 * subscribed to that household. Single-instance deployment assumption —
 * for multi-instance, back this with Redis pub/sub later.
 */
export const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(0);

export const REALTIME_BUS_EVENT = 'household.event';

export interface RealtimeEvent {
  type: string;
  householdId: string;
  entity?: string;
  entityId?: string;
  data?: Record<string, unknown>;
  at: string;
}

export function emitHouseholdEvent(
  householdId: string | null | undefined,
  type: string,
  opts: { entity?: string; entityId?: string; data?: Record<string, unknown> } = {},
): void {
  if (!householdId) return;
  const event: RealtimeEvent = {
    type,
    householdId,
    entity: opts.entity,
    entityId: opts.entityId,
    data: opts.data,
    at: new Date().toISOString(),
  };
  realtimeBus.emit(REALTIME_BUS_EVENT, event);
}

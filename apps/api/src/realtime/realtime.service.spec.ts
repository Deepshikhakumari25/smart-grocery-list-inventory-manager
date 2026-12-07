import { Test } from '@nestjs/testing';
import { lastValueFrom, take } from 'rxjs';
import { timeout } from 'rxjs/operators';
import { emitHouseholdEvent } from './realtime.events';
import { RealtimeService } from './realtime.service';

describe('RealtimeService', () => {
  let service: RealtimeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [RealtimeService],
    }).compile();
    service = moduleRef.get(RealtimeService);
    await service.onModuleInit();
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('delivers events only to subscribers of the same household', async () => {
    const receivedA: any[] = [];
    const receivedB: any[] = [];

    const subA = service.stream('household-A').subscribe((m) => receivedA.push(m.data));
    const subB = service.stream('household-B').subscribe((m) => receivedB.push(m.data));

    emitHouseholdEvent('household-A', 'inventory.item.created', { entityId: 'i1' });
    emitHouseholdEvent('household-B', 'grocery.entry.checked', { entityId: 'e1' });
    emitHouseholdEvent('household-C', 'inventory.item.updated', { entityId: 'i2' });

    // Give the synchronous bus fanout a tick to settle.
    await new Promise((r) => setImmediate(r));

    expect(receivedA).toHaveLength(1);
    expect(receivedA[0].type).toBe('inventory.item.created');
    expect(receivedA[0].householdId).toBe('household-A');

    expect(receivedB).toHaveLength(1);
    expect(receivedB[0].type).toBe('grocery.entry.checked');

    subA.unsubscribe();
    subB.unsubscribe();
  });

  it('does not deliver to unsubscribed clients and cleans up listener sets', async () => {
    const received: any[] = [];
    const sub = service.stream('hh').subscribe((m) => received.push(m.data));

    emitHouseholdEvent('hh', 'inventory.item.created');
    await new Promise((r) => setImmediate(r));
    expect(received).toHaveLength(1);

    sub.unsubscribe();
    emitHouseholdEvent('hh', 'inventory.item.created');
    await new Promise((r) => setImmediate(r));
    expect(received).toHaveLength(1);
    expect(service.subscriberCount).toBe(0);
  });

  it('tracks subscriber count across households', () => {
    const a = service.stream('h1').subscribe();
    const b = service.stream('h1').subscribe();
    const c = service.stream('h2').subscribe();
    expect(service.subscriberCount).toBe(3);
    a.unsubscribe();
    expect(service.subscriberCount).toBe(2);
    b.unsubscribe();
    c.unsubscribe();
    expect(service.subscriberCount).toBe(0);
  });

  it('stream observable emits the realtime event payload', async () => {
    const promise = lastValueFrom(
      service.stream('hh-payload').pipe(take(1), timeout(2000)),
    );
    setImmediate(() =>
      emitHouseholdEvent('hh-payload', 'notifications.generated', {
        data: { createdCount: 3 },
      }),
    );
    const msg: any = await promise;
    expect(msg.data.type).toBe('notifications.generated');
    expect(msg.data.data.createdCount).toBe(3);
    expect(typeof msg.data.at).toBe('string');
  });
});

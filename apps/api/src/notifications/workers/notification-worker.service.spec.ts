import { NotificationWorkerService } from './notification-worker.service';

describe('NotificationWorkerService', () => {
  const makeDeps = () => ({
    queueService: {
      createWorker: jest.fn().mockResolvedValue(null), // force local mode
      scheduleEvery: jest.fn().mockResolvedValue(true),
      onLocalJob: jest.fn().mockReturnValue(jest.fn()),
      enqueueJob: jest.fn().mockResolvedValue({ queued: true, driver: 'local-fallback' }),
    },
    prisma: {
      household: { findMany: jest.fn().mockResolvedValue([{ id: 'hh-1' }]) },
      householdMember: {
        findFirst: jest.fn().mockResolvedValue({ userId: 'owner-1' }),
      },
    },
    notificationsService: {
      evaluateAndGenerate: jest
        .fn()
        .mockResolvedValue({ createdCount: 0, createdIds: [] }),
    },
    deliveryService: {
      deliverNotifications: jest.fn().mockResolvedValue([]),
      deliverPendingForHousehold: jest.fn().mockResolvedValue([]),
    },
    configService: {
      get: jest.fn().mockReturnValue(3600000),
    },
  });

  function makeService(deps: ReturnType<typeof makeDeps>) {
    return new NotificationWorkerService(
      deps.queueService as never,
      deps.prisma as never,
      deps.notificationsService as never,
      deps.deliveryService as never,
      deps.configService as never,
    );
  }

  it('registers a local job handler when BullMQ is unavailable', async () => {
    const deps = makeDeps();
    const svc = makeService(deps);
    await svc.onModuleInit();
    expect(deps.queueService.createWorker).toHaveBeenCalled();
    expect(deps.queueService.onLocalJob).toHaveBeenCalled();
    await svc.onModuleDestroy();
  });

  it('schedules the repeatable evaluate job when BullMQ worker exists', async () => {
    const deps = makeDeps();
    deps.queueService.createWorker.mockResolvedValue({} as never);
    const svc = makeService(deps);
    await svc.onModuleInit();
    expect(deps.queueService.scheduleEvery).toHaveBeenCalledWith(
      'notifications:scheduler:evaluate',
      3600000,
    );
    await svc.onModuleDestroy();
  });

  it('dispatch routes deliver jobs to the delivery service', async () => {
    const deps = makeDeps();
    const svc = makeService(deps);
    await (svc as any).dispatch('notifications:deliver', {
      notificationIds: ['n1', 'n2'],
    });
    expect(deps.deliveryService.deliverNotifications).toHaveBeenCalledWith([
      'n1',
      'n2',
    ]);
  });

  it('dispatch routes evaluate jobs with explicit userId', async () => {
    const deps = makeDeps();
    const svc = makeService(deps);
    await (svc as any).dispatch('notifications:evaluate', {
      householdId: 'hh-1',
      userId: 'user-9',
    });
    expect(deps.notificationsService.evaluateAndGenerate).toHaveBeenCalledWith(
      'hh-1',
      'user-9',
    );
  });

  it('scheduler tick evaluates every household and sweeps pending deliveries', async () => {
    const deps = makeDeps();
    deps.prisma.household.findMany.mockResolvedValue([{ id: 'hh-1' }, { id: 'hh-2' }]);
    const svc = makeService(deps);
    await (svc as any).dispatch('notifications:scheduler:evaluate', {});

    expect(deps.notificationsService.evaluateAndGenerate).toHaveBeenCalledTimes(2);
    expect(deps.deliveryService.deliverPendingForHousehold).toHaveBeenCalledTimes(2);
    expect(deps.deliveryService.deliverPendingForHousehold).toHaveBeenCalledWith(
      'hh-1',
      expect.any(Date),
    );
  });

  it('evaluate job without userId resolves the household owner', async () => {
    const deps = makeDeps();
    const svc = makeService(deps);
    await (svc as any).dispatch('notifications:evaluate', { householdId: 'hh-1' });
    expect(deps.prisma.householdMember.findFirst).toHaveBeenCalled();
    expect(deps.notificationsService.evaluateAndGenerate).toHaveBeenCalledWith(
      'hh-1',
      'owner-1',
      { scheduled: true },
    );
  });

  it('unknown job names are ignored without throwing', async () => {
    const deps = makeDeps();
    const svc = makeService(deps);
    const result = await (svc as any).dispatch('notifications:bogus', {});
    expect(result).toEqual({ ignored: 'notifications:bogus' });
  });

  it('local fallback retries failed jobs with exponential backoff', async () => {
    const deps = makeDeps();
    deps.deliveryService.deliverNotifications
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce([]);
    const svc = makeService(deps);
    const start = Date.now();
    await (svc as any).handleLocalJob({
      id: 'j1',
      name: 'notifications:deliver',
      data: { notificationIds: ['n1'] },
    });
    expect(deps.deliveryService.deliverNotifications).toHaveBeenCalledTimes(2);
    expect(Date.now() - start).toBeGreaterThanOrEqual(900); // ~1s backoff
  });
});

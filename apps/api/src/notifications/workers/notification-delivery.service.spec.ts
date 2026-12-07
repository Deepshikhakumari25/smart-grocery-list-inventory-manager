import { NotificationDeliveryService } from './notification-delivery.service';

const NOTIF = {
  id: 'notif-1',
  householdId: 'hh-1',
  userId: null,
  title: 'Low stock: Milk',
  message: 'Milk is low',
  type: 'LOW_STOCK',
};

const USER = { id: 'user-1', email: 'user@example.com', name: 'User' };
const PREF_ON = {
  emailEnabled: true,
  pushEnabled: false,
};

function makePrisma(overrides: Record<string, any> = {}) {
  const deliveries = new Map<string, any>();
  return {
    deliveries,
    notification: {
      findUnique: jest.fn().mockResolvedValue(NOTIF),
    },
    householdMember: {
      findMany: jest.fn().mockResolvedValue([{ userId: 'user-1' }]),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue(USER),
    },
    notificationPreference: {
      findUnique: jest.fn().mockResolvedValue(PREF_ON),
    },
    notificationDelivery: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where.idempotencyKey ?? where.id;
        for (const d of deliveries.values()) {
          if (d.idempotencyKey === key || d.id === key) return d;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        for (const d of deliveries.values()) {
          if (d.idempotencyKey === data.idempotencyKey) {
            const err: any = new Error('unique');
            err.code = 'P2002';
            throw err;
          }
        }
        const row = {
          id: `del-${deliveries.size + 1}`,
          attempts: 0,
          status: 'PENDING',
          lastError: null,
          deliveredAt: null,
          ...data,
        };
        deliveries.set(row.id, row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = deliveries.get(where.id);
        if (row) Object.assign(row, data);
        return row;
      }),
      deleteMany: jest.fn(),
    },
    pushSubscription: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
    },
    ...overrides,
  };
}

const emailOk = { send: jest.fn().mockResolvedValue({ delivered: true }) };
const pushOk = {
  sendToUser: jest.fn().mockResolvedValue({ delivered: 1, failed: 0 }),
};

describe('NotificationDeliveryService', () => {
  beforeEach(() => jest.clearAllMocks());

  function makeService(prisma: any, email = emailOk, push = pushOk) {
    return new NotificationDeliveryService(
      prisma as never,
      email as never,
      push as never,
    );
  }

  it('delivers IN_APP and EMAIL when preferences enable email', async () => {
    const prisma = makePrisma();
    const svc = makeService(prisma);
    const [summary] = await svc.deliverNotifications(['notif-1']);

    expect(summary.delivered).toBe(2); // IN_APP + EMAIL
    expect(emailOk.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@example.com' }),
    );
    const statuses = [...prisma.deliveries.values()].map((d) => d.status);
    expect(statuses).toEqual(['DELIVERED', 'DELIVERED']);
  });

  it('respects user preferences — email disabled means no EMAIL attempt', async () => {
    const prisma = makePrisma();
    prisma.notificationPreference.findUnique.mockResolvedValue({
      emailEnabled: false,
      pushEnabled: false,
    });
    const svc = makeService(prisma);
    const [summary] = await svc.deliverNotifications(['notif-1']);

    expect(summary.attempted).toBe(1); // IN_APP only
    expect(emailOk.send).not.toHaveBeenCalled();
  });

  it('records SKIPPED with reason when email adapter is disabled', async () => {
    const prisma = makePrisma();
    const disabledEmail = {
      send: jest.fn().mockResolvedValue({
        delivered: false,
        reason: 'SMTP_HOST not configured',
      }),
    };
    const svc = makeService(prisma, disabledEmail);
    const [summary] = await svc.deliverNotifications(['notif-1']);

    const emailRow = [...prisma.deliveries.values()].find(
      (d) => d.channel === 'EMAIL',
    );
    expect(emailRow.status).toBe('SKIPPED');
    expect(emailRow.lastError).toContain('SMTP_HOST');
    expect(summary.skipped).toBe(1);
  });

  it('is idempotent — a second delivery run does not resend email', async () => {
    const prisma = makePrisma();
    const svc = makeService(prisma);
    await svc.deliverNotifications(['notif-1']);
    emailOk.send.mockClear();

    const [summary] = await svc.deliverNotifications(['notif-1']);
    expect(emailOk.send).not.toHaveBeenCalled();
    expect(summary.delivered).toBe(2); // short-circuits as already DELIVERED
  });

  it('records FAILED and sanitizes errors containing emails', async () => {
    const prisma = makePrisma();
    const failingEmail = {
      send: jest.fn().mockRejectedValue(new Error('550 user@example.com rejected')),
    };
    const svc = makeService(prisma, failingEmail);
    const [summary] = await svc.deliverNotifications(['notif-1']);

    const emailRow = [...prisma.deliveries.values()].find(
      (d) => d.channel === 'EMAIL',
    );
    expect(emailRow.status).toBe('FAILED');
    expect(emailRow.lastError).not.toContain('user@example.com');
    expect(emailRow.lastError).toContain('[email]');
    expect(summary.failed).toBe(1);
  });

  it('targets only the specific user for user-scoped notifications', async () => {
    const prisma = makePrisma();
    prisma.notification.findUnique.mockResolvedValue({
      ...NOTIF,
      userId: 'user-1',
    });
    prisma.householdMember.findMany.mockResolvedValue([{ userId: 'user-1' }]);
    const svc = makeService(prisma);
    await svc.deliverNotifications(['notif-1']);

    expect(prisma.householdMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1' }),
      }),
    );
  });

  it('skips push when user has pushEnabled but no subscriptions', async () => {
    const prisma = makePrisma();
    prisma.notificationPreference.findUnique.mockResolvedValue({
      emailEnabled: false,
      pushEnabled: true,
    });
    const noSubsPush = {
      sendToUser: jest.fn().mockResolvedValue({
        delivered: 0,
        failed: 0,
        reason: 'no_push_subscriptions',
      }),
    };
    const svc = makeService(prisma, emailOk, noSubsPush);
    const [summary] = await svc.deliverNotifications(['notif-1']);

    const pushRow = [...prisma.deliveries.values()].find(
      (d) => d.channel === 'PUSH',
    );
    expect(pushRow.status).toBe('SKIPPED');
    expect(pushRow.lastError).toBe('no_push_subscriptions');
    expect(summary.skipped).toBe(1);
  });

  it('marks push delivered when adapter reports delivery', async () => {
    const prisma = makePrisma();
    prisma.notificationPreference.findUnique.mockResolvedValue({
      emailEnabled: false,
      pushEnabled: true,
    });
    prisma.pushSubscription.findMany.mockResolvedValue([
      { id: 's1', endpoint: 'https://push.example/x', p256dh: 'k', auth: 'a' },
    ]);
    const svc = makeService(prisma);
    const [summary] = await svc.deliverNotifications(['notif-1']);

    const pushRow = [...prisma.deliveries.values()].find(
      (d) => d.channel === 'PUSH',
    );
    expect(pushRow.status).toBe('DELIVERED');
    expect(summary.delivered).toBe(2); // IN_APP + PUSH
  });

  it('handles missing notification gracefully', async () => {
    const prisma = makePrisma();
    prisma.notification.findUnique.mockResolvedValue(null);
    const svc = makeService(prisma);
    const [summary] = await svc.deliverNotifications(['gone']);
    expect(summary.attempted).toBe(0);
  });
});

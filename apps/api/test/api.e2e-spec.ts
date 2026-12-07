import { INestApplication, VersioningType, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';

describe('API e2e (smoke)', () => {
  let app: INestApplication;
  let accessToken: string;
  let householdId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns ok', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated inventory access', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/inventory/items');
    expect([401, 403]).toContain(res.status);
  });

  it('logs in seeded user and reads household-scoped data', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'alice@example.com', password: 'Password123!' });

    expect(login.status).toBe(200);
    accessToken = login.body.accessToken;
    householdId = login.body.user.activeHouseholdId;
    expect(accessToken).toBeTruthy();
    expect(householdId).toBeTruthy();

    const items = await request(app.getHttpServer())
      .get('/api/v1/inventory/items')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-household-id', householdId);
    expect(items.status).toBe(200);
    expect(Array.isArray(items.body.items)).toBe(true);

    const suggestions = await request(app.getHttpServer())
      .get('/api/v1/suggestions/low-stock')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-household-id', householdId);
    expect(suggestions.status).toBe(200);
    expect(Array.isArray(suggestions.body)).toBe(true);

    const lists = await request(app.getHttpServer())
      .get('/api/v1/grocery-lists')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-household-id', householdId);
    expect(lists.status).toBe(200);
    expect(lists.body.items.length).toBeGreaterThan(0);
  });
});

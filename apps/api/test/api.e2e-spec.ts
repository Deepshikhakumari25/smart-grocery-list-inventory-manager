import { INestApplication, VersioningType, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as http from 'http';
import { AddressInfo } from 'net';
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

  describe('SSE realtime stream', () => {
    let baseUrl: string;
    let server: http.Server;

    beforeAll(async () => {
      server = app.getHttpServer() as http.Server;
      if (!server.listening) {
        await new Promise<void>((resolve) => server.listen(0, resolve));
      }
      const { port } = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${port}/api/v1`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    /** Read SSE frames until `predicate` matches or timeout. */
    const readUntil = (
      req: http.ClientRequest,
      res: http.IncomingMessage,
      predicate: (frame: string) => boolean,
      timeoutMs = 8000,
    ): Promise<string> =>
      new Promise((resolve, reject) => {
        let buf = '';
        const timer = setTimeout(
          () => reject(new Error(`SSE timeout. Received: ${buf.slice(0, 500)}`)),
          timeoutMs,
        );
        res.on('data', (chunk) => {
          buf += chunk.toString();
          if (predicate(buf)) {
            clearTimeout(timer);
            resolve(buf);
          }
        });
        res.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        req.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

    it('rejects unauthenticated SSE connections', async () => {
      const status = await new Promise<number>((resolve, reject) => {
        http
          .get(`${baseUrl}/realtime/stream?householdId=${householdId}`, (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          })
          .on('error', reject);
      });
      expect(status).toBe(401);
    });

    it('rejects SSE subscription to a household the user is not a member of', async () => {
      const status = await new Promise<number>((resolve, reject) => {
        http
          .get(
            `${baseUrl}/realtime/stream?householdId=00000000-0000-0000-0000-000000000000&token=${accessToken}`,
            (res) => {
              res.resume();
              resolve(res.statusCode ?? 0);
            },
          )
          .on('error', reject);
      });
      expect(status).toBe(403);
    });

    it('streams household events over SSE after an authenticated REST mutation', async () => {
      const framesPromise = new Promise<{ status: number; body: string }>(
        (resolve, reject) => {
          const req = http.get(
            `${baseUrl}/realtime/stream?householdId=${householdId}&token=${accessToken}`,
            (res) => {
              if (res.statusCode !== 200) {
                res.resume();
                resolve({ status: res.statusCode ?? 0, body: '' });
                return;
              }
              readUntil(
                req,
                res,
                (buf) => buf.includes('inventory.item.created'),
              )
                .then((body) => resolve({ status: 200, body }))
                .catch(reject);
            },
          );
          req.on('error', reject);
          req.setTimeout(10000, () => req.destroy(new Error('SSE connect timeout')));
        },
      );

      // Give the SSE connection a moment to register, then mutate inventory.
      await new Promise((r) => setTimeout(r, 300));
      const create = await request(app.getHttpServer())
        .post('/api/v1/inventory/items')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('x-household-id', householdId)
        .send({
          name: `SSE Test Item ${Date.now()}`,
          defaultUnit: 'PIECE',
          category: 'Test',
        });
      expect([200, 201]).toContain(create.status);

      const { status, body } = await framesPromise;
      expect(status).toBe(200);
      expect(body).toContain('data:');
      expect(body).toContain('inventory.item.created');
      expect(body).toContain(householdId);
    });
  });
});

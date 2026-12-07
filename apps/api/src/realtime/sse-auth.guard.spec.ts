import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { SseAuthGuard } from './sse-auth.guard';

describe('SseAuthGuard', () => {
  const VALID_TOKEN = 'valid.token.here';

  const mockJwt = {
    verifyAsync: jest.fn(),
  };
  const mockConfig = {
    get: jest.fn((key: string) =>
      key === 'jwt.accessSecret' ? 'test_secret' : undefined,
    ),
  };
  const mockPrisma = {
    user: { findUnique: jest.fn() },
    householdMember: { findUnique: jest.fn() },
  };

  let guard: SseAuthGuard;

  const ctxFor = (query: Record<string, string>, headers: Record<string, string> = {}) => {
    const request: any = { query, headers };
    return {
      request,
      context: {
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext,
    };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new SseAuthGuard(
      mockJwt as never,
      mockConfig as never,
      mockPrisma as never,
    );
    mockJwt.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'a@b.c',
      type: 'access',
    });
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      activeHouseholdId: 'hh-active',
    });
    mockPrisma.householdMember.findUnique.mockResolvedValue({
      householdId: 'hh-active',
    });
  });

  it('rejects requests without a token', async () => {
    const { context } = ctxFor({ householdId: 'hh-active' });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects invalid/expired tokens', async () => {
    mockJwt.verifyAsync.mockRejectedValue(new Error('bad sig'));
    const { context } = ctxFor({ token: VALID_TOKEN, householdId: 'hh-active' });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects non-access token types', async () => {
    mockJwt.verifyAsync.mockResolvedValue({ sub: 'user-1', type: 'refresh' });
    const { context } = ctxFor({ token: VALID_TOKEN, householdId: 'hh-active' });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('accepts Bearer header auth as well as query token', async () => {
    const { context } = ctxFor(
      {},
      { authorization: `Bearer ${VALID_TOKEN}` },
    );
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('rejects subscription to a household the user does not belong to', async () => {
    mockPrisma.householdMember.findUnique.mockResolvedValue(null);
    const { context } = ctxFor({ token: VALID_TOKEN, householdId: 'hh-other' });
    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
    // Membership was checked against the *requested* household, not the active one.
    expect(mockPrisma.householdMember.findUnique).toHaveBeenCalledWith({
      where: {
        householdId_userId: { householdId: 'hh-other', userId: 'user-1' },
      },
      select: { householdId: true },
    });
  });

  it('falls back to the user active household when householdId is omitted', async () => {
    const { context, request } = ctxFor({ token: VALID_TOKEN });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.sseAuth).toEqual({ userId: 'user-1', householdId: 'hh-active' });
  });

  it('rejects when no household can be resolved', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      activeHouseholdId: null,
    });
    const { context } = ctxFor({ token: VALID_TOKEN });
    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });
});

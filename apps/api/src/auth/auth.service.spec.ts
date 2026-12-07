import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'jwt.accessSecret') return 'test_access_secret_32_characters_long';
      if (key === 'jwt.refreshSecret') return 'test_refresh_secret_32_characters_long';
      if (key === 'jwt.accessExpiresIn') return '15m';
      if (key === 'jwt.refreshExpiresIn') return '7d';
      return undefined;
    }),
  };

  const mockJwt = {
    signAsync: jest.fn().mockResolvedValue('signed.jwt.token'),
  };

  it('prevents duplicate account registration', async () => {
    const mockPrisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1' }) },
    };
    const service = new AuthService(
      mockPrisma as never,
      mockJwt as never,
      mockConfig as never,
    );

    await expect(
      service.register({
        name: 'Alice',
        email: 'ALICE@example.com',
        password: 'Password123!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('revokes entire token family on refresh token reuse detection', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const mockPrisma = {
      refreshToken: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rt-1',
          userId: 'u1',
          familyId: 'fam-1',
          revokedAt: new Date('2026-12-01T00:00:00Z'),
          expiresAt: new Date(Date.now() + 86400000),
          user: { id: 'u1', name: 'Alice', email: 'alice@example.com', activeHouseholdId: null },
        }),
        updateMany,
      },
    };
    const service = new AuthService(
      mockPrisma as never,
      mockJwt as never,
      mockConfig as never,
    );

    await expect(
      service.refresh({ refreshToken: 'reused-token-value-123456' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});

import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { HouseholdRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, LogoutDto, RefreshTokenDto, RegisterDto } from './dto/auth.dto';

export interface TokenMetadata {
  userAgent?: string;
  ipAddress?: string;
}

@Injectable()
export class AuthService {
  private readonly saltRounds = 10;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  private parseRefreshDurationMs(): number {
    const raw = this.configService.get<string>('jwt.refreshExpiresIn') ?? '7d';
    const match = /^(\d+)([smhd])$/.exec(raw.trim());
    if (!match) return 7 * 24 * 60 * 60 * 1000;
    const value = Number(match[1]);
    const unit = match[2];
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return value * multipliers[unit];
  }

  private async issueTokens(
    user: { id: string; email: string; name: string; activeHouseholdId: string | null },
    metadata: TokenMetadata = {},
    existingFamilyId?: string,
  ) {
    const accessSecret =
      this.configService.get<string>('jwt.accessSecret') ??
      'dev_fallback_access_secret_32_chars_min';
    const accessExpiresIn =
      this.configService.get<string>('jwt.accessExpiresIn') ?? '15m';

    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        type: 'access',
      },
      {
        secret: accessSecret,
        expiresIn: accessExpiresIn as `${number}${'s' | 'm' | 'h' | 'd'}`,
      },
    );

    const rawRefreshToken = randomBytes(48).toString('hex');
    const tokenHash = this.hashToken(rawRefreshToken);
    const familyId = existingFamilyId ?? randomUUID();
    const expiresAt = new Date(Date.now() + this.parseRefreshDurationMs());

    const storedRefresh = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        expiresAt,
        userAgent: metadata.userAgent?.slice(0, 512),
        ipAddress: metadata.ipAddress?.slice(0, 64),
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      refreshTokenId: storedRefresh.id,
      expiresIn: accessExpiresIn,
      user,
    };
  }

  async register(dto: RegisterDto, metadata: TokenMetadata = {}) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, this.saltRounds);

    const user = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          name: dto.name.trim(),
          email,
          passwordHash,
        },
        select: {
          id: true,
          name: true,
          email: true,
          activeHouseholdId: true,
          createdAt: true,
        },
      });

      if (dto.householdName && dto.householdName.trim().length >= 2) {
        const household = await tx.household.create({
          data: {
            name: dto.householdName.trim(),
            members: {
              create: {
                userId: createdUser.id,
                role: HouseholdRole.OWNER,
              },
            },
          },
        });

        return tx.user.update({
          where: { id: createdUser.id },
          data: { activeHouseholdId: household.id },
          select: {
            id: true,
            name: true,
            email: true,
            activeHouseholdId: true,
            createdAt: true,
          },
        });
      }

      return createdUser;
    });

    const tokens = await this.issueTokens(user, metadata);
    return {
      user: tokens.user,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
    };
  }

  async login(dto: LoginDto, metadata: TokenMetadata = {}) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        passwordHash: true,
        activeHouseholdId: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      activeHouseholdId: user.activeHouseholdId,
    };

    const tokens = await this.issueTokens(safeUser, metadata);
    return {
      user: tokens.user,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
    };
  }

  async refresh(dto: RefreshTokenDto, metadata: TokenMetadata = {}) {
    const tokenHash = this.hashToken(dto.refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            activeHouseholdId: true,
          },
        },
      },
    });

    if (!existing) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Reuse detection: if an already-revoked refresh token is presented, revoke the entire family
    if (existing.revokedAt !== null) {
      await this.prisma.refreshToken.updateMany({
        where: {
          familyId: existing.familyId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected. Please log in again.');
    }

    if (existing.expiresAt <= new Date()) {
      await this.prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token has expired');
    }

    const rawRefreshToken = randomBytes(48).toString('hex');
    const newHash = this.hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + this.parseRefreshDurationMs());

    await this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: newHash,
          familyId: existing.familyId,
          expiresAt,
          userAgent: metadata.userAgent?.slice(0, 512),
          ipAddress: metadata.ipAddress?.slice(0, 64),
        },
      });

      const updated = await tx.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: {
          revokedAt: new Date(),
          replacedByTokenId: created.id,
        },
      });

      if (updated.count === 0) {
        throw new UnauthorizedException('Refresh token was already consumed');
      }
    });

    const accessSecret =
      this.configService.get<string>('jwt.accessSecret') ??
      'dev_fallback_access_secret_32_chars_min';
    const accessExpiresIn =
      this.configService.get<string>('jwt.accessExpiresIn') ?? '15m';

    const accessToken = await this.jwtService.signAsync(
      {
        sub: existing.user.id,
        email: existing.user.email,
        type: 'access',
      },
      {
        secret: accessSecret,
        expiresIn: accessExpiresIn as `${number}${'s' | 'm' | 'h' | 'd'}`,
      },
    );

    return {
      user: existing.user,
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: accessExpiresIn,
    };
  }

  async logout(userId: string, dto: LogoutDto) {
    if (dto.allSessions) {
      const result = await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { revokedCount: result.count };
    }

    if (dto.refreshToken) {
      const tokenHash = this.hashToken(dto.refreshToken);
      const result = await this.prisma.refreshToken.updateMany({
        where: { userId, tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { revokedCount: result.count };
    }

    const result = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revokedCount: result.count };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        activeHouseholdId: true,
        createdAt: true,
        memberships: {
          select: {
            role: true,
            household: {
              select: {
                id: true,
                name: true,
                timezone: true,
                currency: true,
              },
            },
          },
        },
      },
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return user;
  }
}

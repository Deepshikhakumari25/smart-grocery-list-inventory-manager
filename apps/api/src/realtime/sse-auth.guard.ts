import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { JwtPayload } from '../auth/strategies/jwt.strategy';

export interface SseAuthContext {
  userId: string;
  householdId: string;
}

/**
 * Authenticates SSE connections. EventSource cannot send Authorization
 * headers, so the access token is accepted via `?token=` query param or the
 * standard Bearer header (non-browser clients). Household membership is
 * verified against `household_members` — clients only receive events for
 * households they belong to.
 */
@Injectable()
export class SseAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // NOTE: this guard IS the authenticator for the SSE endpoint. The route is
    // marked @Public() so the global JwtAuthGuard skips it; do not re-check
    // IS_PUBLIC_KEY here or every connection would be admitted unauthenticated.
    const request = context.switchToHttp().getRequest();
    const token =
      (typeof request.query?.token === 'string' ? request.query.token : undefined) ??
      this.extractBearer(request.headers?.authorization);

    if (!token) {
      throw new UnauthorizedException('Missing realtime auth token');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret:
          this.configService.get<string>('jwt.accessSecret') ??
          'dev_fallback_access_secret_32_chars_min',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired realtime token');
    }

    if (!payload?.sub || payload.type !== 'access') {
      throw new UnauthorizedException('Invalid token type');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, activeHouseholdId: true },
    });
    if (!user) throw new UnauthorizedException('User not found');

    const requested =
      typeof request.query?.householdId === 'string'
        ? request.query.householdId
        : user.activeHouseholdId;

    if (!requested) {
      throw new ForbiddenException('No household selected');
    }

    const membership = await this.prisma.householdMember.findUnique({
      where: { householdId_userId: { householdId: requested, userId: user.id } },
      select: { householdId: true },
    });
    if (!membership) {
      // Never leak whether the household exists — same 403 either way.
      throw new ForbiddenException('Not a member of this household');
    }

    request.sseAuth = { userId: user.id, householdId: requested } satisfies SseAuthContext;
    return true;
  }

  private extractBearer(header?: string): string | undefined {
    if (!header) return undefined;
    const [scheme, value] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' && value ? value : undefined;
  }
}

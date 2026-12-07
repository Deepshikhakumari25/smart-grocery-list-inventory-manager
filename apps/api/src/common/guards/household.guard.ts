import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { HouseholdRole } from '@prisma/client';
import { isUUID } from 'class-validator';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import {
  HOUSEHOLD_ROLES_KEY,
  VerifiedHouseholdContext,
} from '../decorators/household.decorator';

@Injectable()
export class HouseholdGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<
      Request & {
        user?: AuthenticatedUser;
        householdContext?: VerifiedHouseholdContext;
      }
    >();

    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    const paramId = request.params?.householdId;
    const headerRaw = request.headers['x-household-id'];
    const headerId = Array.isArray(headerRaw) ? headerRaw[0] : headerRaw;
    const queryId =
      typeof request.query?.householdId === 'string'
        ? request.query.householdId
        : undefined;
    const bodyId =
      request.body &&
      typeof request.body === 'object' &&
      typeof (request.body as Record<string, unknown>).householdId === 'string'
        ? ((request.body as Record<string, unknown>).householdId as string)
        : undefined;

    const explicitCandidates = [paramId, headerId, queryId, bodyId].filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0,
    );
    const uniqueExplicit = new Set(explicitCandidates);
    if (uniqueExplicit.size > 1) {
      throw new BadRequestException('Conflicting householdId values supplied');
    }

    const householdId = explicitCandidates[0] ?? user.activeHouseholdId;
    if (!householdId) {
      throw new BadRequestException(
        'No active household selected. Pass x-household-id header or switch active household.',
      );
    }

    if (!isUUID(householdId)) {
      throw new BadRequestException('Invalid householdId format');
    }

    const membership = await this.prisma.householdMember.findUnique({
      where: {
        householdId_userId: {
          householdId,
          userId: user.id,
        },
      },
      select: {
        householdId: true,
        userId: true,
        role: true,
      },
    });

    if (!membership) {
      throw new ForbiddenException('You do not have access to this household');
    }

    const requiredRoles = this.reflector.getAllAndOverride<HouseholdRole[]>(
      HOUSEHOLD_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(membership.role)) {
        throw new ForbiddenException(
          `Requires household role: ${requiredRoles.join(' or ')}`,
        );
      }
    }

    request.householdContext = membership;
    return true;
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HouseholdRole, InvitationStatus } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { ActivityService } from '../activity/activity.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { emitHouseholdEvent } from '../realtime/realtime.events';
import {
  ChangeMemberRoleDto,
  CreateHouseholdDto,
  InviteMemberDto,
  RespondInvitationDto,
  TransferOwnershipDto,
  UpdateHouseholdDto,
} from './dto/households.dto';

@Injectable()
export class HouseholdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: ActivityService,
  ) {}

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  async create(userId: string, dto: CreateHouseholdDto) {
    const household = await this.prisma.$transaction(async (tx) => {
      const created = await tx.household.create({
        data: {
          name: dto.name.trim(),
          timezone: dto.timezone?.trim() || 'UTC',
          currency: (dto.currency?.trim() || 'USD').toUpperCase(),
          members: {
            create: {
              userId,
              role: HouseholdRole.OWNER,
            },
          },
        },
        include: {
          members: {
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          },
        },
      });

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { activeHouseholdId: true },
      });
      if (!user?.activeHouseholdId) {
        await tx.user.update({
          where: { id: userId },
          data: { activeHouseholdId: created.id },
        });
      }

      await this.activityService.log(
        {
          householdId: created.id,
          actorUserId: userId,
          action: 'HOUSEHOLD_CREATED',
          entityType: 'Household',
          entityId: created.id,
          metadata: { name: created.name },
        },
        tx,
      );

      return created;
    });

    return household;
  }

  async listForUser(userId: string) {
    const memberships = await this.prisma.householdMember.findMany({
      where: { userId },
      include: {
        household: {
          include: {
            _count: {
              select: { members: true, items: true, groceryLists: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      role: m.role,
      joinedAt: m.createdAt,
      ...m.household,
    }));
  }

  async getDetail(householdId: string) {
    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, name: true, email: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!household) {
      throw new NotFoundException('Household not found');
    }
    return household;
  }

  async update(householdId: string, actorUserId: string, dto: UpdateHouseholdDto) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.household.update({
        where: { id: householdId },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.timezone ? { timezone: dto.timezone.trim() } : {}),
          ...(dto.currency ? { currency: dto.currency.trim().toUpperCase() } : {}),
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'HOUSEHOLD_UPDATED',
          entityType: 'Household',
          entityId: householdId,
        },
        tx,
      );

      return result;
    });

    return updated;
  }

  async switchActive(userId: string, householdId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { activeHouseholdId: householdId },
    });

    return { activeHouseholdId: householdId };
  }

  async inviteMember(
    householdId: string,
    actorUserId: string,
    dto: InviteMemberDto,
  ) {
    if (dto.role === HouseholdRole.OWNER) {
      throw new BadRequestException(
        'Cannot invite a user directly as OWNER. Use ownership transfer instead.',
      );
    }

    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      const existingMember = await this.prisma.householdMember.findUnique({
        where: {
          householdId_userId: {
            householdId,
            userId: existingUser.id,
          },
        },
      });
      if (existingMember) {
        throw new ConflictException('User is already a member of this household');
      }
    }

    const now = new Date();
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(
      now.getTime() + (dto.expiresInDays ?? 7) * 24 * 60 * 60 * 1000,
    );

    const invitation = await this.prisma.$transaction(async (tx) => {
      // Mark any stale pending invitations past expiration as EXPIRED
      await tx.householdInvitation.updateMany({
        where: {
          householdId,
          email,
          status: InvitationStatus.PENDING,
          expiresAt: { lte: now },
        },
        data: { status: InvitationStatus.EXPIRED },
      });

      const activePending = await tx.householdInvitation.findFirst({
        where: {
          householdId,
          email,
          status: InvitationStatus.PENDING,
        },
      });

      if (activePending) {
        throw new ConflictException(
          'An active pending invitation already exists for this email in this household',
        );
      }

      const created = await tx.householdInvitation.create({
        data: {
          householdId,
          invitedById: actorUserId,
          email,
          role: dto.role ?? HouseholdRole.MEMBER,
          tokenHash,
          expiresAt,
        },
        select: {
          id: true,
          householdId: true,
          email: true,
          role: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'HOUSEHOLD_INVITATION_SENT',
          entityType: 'HouseholdInvitation',
          entityId: created.id,
          metadata: { email, role: created.role },
        },
        tx,
      );

      return created;
    });

    emitHouseholdEvent(householdId, 'household.invitation.created', { entityId: invitation.id });
    return {
      invitation,
      invitationToken: rawToken,
    };
  }

  async listInvitations(householdId: string) {
    return this.prisma.householdInvitation.findMany({
      where: { householdId },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
        respondedAt: true,
        createdAt: true,
        invitedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listPendingForUser(userEmail: string) {
    return this.prisma.householdInvitation.findMany({
      where: {
        email: userEmail.trim().toLowerCase(),
        status: InvitationStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        householdId: true,
        role: true,
        status: true,
        expiresAt: true,
        createdAt: true,
        household: { select: { id: true, name: true } },
        invitedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async acceptInvitation(user: AuthenticatedUser, dto: RespondInvitationDto) {
    const tokenHash = this.hashToken(dto.token.trim());
    const userEmail = user.email.trim().toLowerCase();

    return this.prisma.$transaction(async (tx) => {
      const invitation = await tx.householdInvitation.findUnique({
        where: { tokenHash },
      });

      if (!invitation) {
        throw new NotFoundException('Invalid invitation token');
      }
      if (invitation.email !== userEmail) {
        throw new ForbiddenException(
          'This invitation belongs to a different email address',
        );
      }
      if (invitation.status !== InvitationStatus.PENDING) {
        throw new BadRequestException(
          `Invitation cannot be accepted (current status: ${invitation.status})`,
        );
      }
      if (invitation.expiresAt <= new Date()) {
        await tx.householdInvitation.update({
          where: { id: invitation.id },
          data: { status: InvitationStatus.EXPIRED },
        });
        throw new BadRequestException('Invitation has expired');
      }

      const existingMembership = await tx.householdMember.findUnique({
        where: {
          householdId_userId: {
            householdId: invitation.householdId,
            userId: user.id,
          },
        },
      });
      if (existingMembership) {
        throw new ConflictException('You are already a member of this household');
      }

      const member = await tx.householdMember.create({
        data: {
          householdId: invitation.householdId,
          userId: user.id,
          role: invitation.role,
        },
      });

      await tx.householdInvitation.update({
        where: { id: invitation.id },
        data: {
          status: InvitationStatus.ACCEPTED,
          acceptedById: user.id,
          respondedAt: new Date(),
        },
      });

      if (!user.activeHouseholdId) {
        await tx.user.update({
          where: { id: user.id },
          data: { activeHouseholdId: invitation.householdId },
        });
      }

      await this.activityService.log(
        {
          householdId: invitation.householdId,
          actorUserId: user.id,
          action: 'HOUSEHOLD_INVITATION_ACCEPTED',
          entityType: 'HouseholdMember',
          entityId: member.id,
        },
        tx,
      );

      emitHouseholdEvent(invitation.householdId, 'household.member.joined', { entityId: member.id });
      return {
        accepted: true,
        householdId: invitation.householdId,
        role: member.role,
      };
    });
  }

  async rejectInvitation(user: AuthenticatedUser, dto: RespondInvitationDto) {
    const tokenHash = this.hashToken(dto.token.trim());
    const userEmail = user.email.trim().toLowerCase();

    const invitation = await this.prisma.householdInvitation.findUnique({
      where: { tokenHash },
    });
    if (!invitation) {
      throw new NotFoundException('Invalid invitation token');
    }
    if (invitation.email !== userEmail) {
      throw new ForbiddenException(
        'This invitation belongs to a different email address',
      );
    }
    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(
        `Invitation cannot be rejected (current status: ${invitation.status})`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.householdInvitation.update({
        where: { id: invitation.id },
        data: {
          status: InvitationStatus.REJECTED,
          respondedAt: new Date(),
        },
      });

      await this.activityService.log(
        {
          householdId: invitation.householdId,
          actorUserId: user.id,
          action: 'HOUSEHOLD_INVITATION_REJECTED',
          entityType: 'HouseholdInvitation',
          entityId: invitation.id,
        },
        tx,
      );
    });

    return { rejected: true, householdId: invitation.householdId };
  }

  async revokeInvitation(
    householdId: string,
    actorUserId: string,
    invitationId: string,
  ) {
    const invitation = await this.prisma.householdInvitation.findFirst({
      where: { id: invitationId, householdId },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException('Only pending invitations can be revoked');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.householdInvitation.update({
        where: { id: invitationId },
        data: { status: InvitationStatus.REVOKED, respondedAt: new Date() },
        select: { id: true, status: true },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'HOUSEHOLD_INVITATION_REVOKED',
          entityType: 'HouseholdInvitation',
          entityId: invitationId,
        },
        tx,
      );

      return updated;
    });
  }

  async changeMemberRole(
    householdId: string,
    actorUserId: string,
    targetUserId: string,
    dto: ChangeMemberRoleDto,
  ) {
    if (dto.role === HouseholdRole.OWNER) {
      throw new BadRequestException(
        'Use the transfer-ownership endpoint to assign OWNER role',
      );
    }
    if (actorUserId === targetUserId) {
      throw new BadRequestException('Cannot change your own role');
    }

    const target = await this.prisma.householdMember.findUnique({
      where: { householdId_userId: { householdId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException('Target household member not found');
    }
    if (target.role === HouseholdRole.OWNER) {
      throw new ForbiddenException('Cannot demote the household owner directly');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.householdMember.update({
        where: { id: target.id },
        data: { role: dto.role },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'HOUSEHOLD_MEMBER_ROLE_CHANGED',
          entityType: 'HouseholdMember',
          entityId: updated.id,
          metadata: { targetUserId, newRole: dto.role },
        },
        tx,
      );

      emitHouseholdEvent(householdId, 'household.member.role_changed', { entityId: targetUserId });
      return updated;
    });
  }

  async removeMember(
    householdId: string,
    actorUserId: string,
    actorRole: HouseholdRole,
    targetUserId: string,
  ) {
    const target = await this.prisma.householdMember.findUnique({
      where: { householdId_userId: { householdId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException('Household member not found');
    }

    const isSelf = actorUserId === targetUserId;
    if (target.role === HouseholdRole.OWNER) {
      throw new ForbiddenException(
        'Household owner cannot be removed. Transfer ownership first.',
      );
    }

    if (!isSelf) {
      if (actorRole === HouseholdRole.MEMBER) {
        throw new ForbiddenException('Members cannot remove other members');
      }
      if (
        actorRole === HouseholdRole.ADMIN &&
        target.role === HouseholdRole.ADMIN
      ) {
        throw new ForbiddenException('Admins cannot remove other admins');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.householdMember.delete({ where: { id: target.id } });

      const targetUser = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { activeHouseholdId: true },
      });
      if (targetUser?.activeHouseholdId === householdId) {
        const nextMembership = await tx.householdMember.findFirst({
          where: { userId: targetUserId },
          orderBy: { createdAt: 'asc' },
        });
        await tx.user.update({
          where: { id: targetUserId },
          data: { activeHouseholdId: nextMembership?.householdId ?? null },
        });
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: isSelf ? 'HOUSEHOLD_MEMBER_LEFT' : 'HOUSEHOLD_MEMBER_REMOVED',
          entityType: 'HouseholdMember',
          entityId: target.id,
          metadata: { targetUserId },
        },
        tx,
      );
    });

    emitHouseholdEvent(householdId, 'household.member.removed', { entityId: targetUserId });
    return { removed: true, userId: targetUserId };
  }

  async transferOwnership(
    householdId: string,
    currentOwnerId: string,
    dto: TransferOwnershipDto,
  ) {
    if (currentOwnerId === dto.newOwnerUserId) {
      throw new BadRequestException('Target user is already the owner');
    }

    return this.prisma.$transaction(async (tx) => {
      const currentOwner = await tx.householdMember.findUnique({
        where: { householdId_userId: { householdId, userId: currentOwnerId } },
      });
      if (!currentOwner || currentOwner.role !== HouseholdRole.OWNER) {
        throw new ForbiddenException('Only the current owner can transfer ownership');
      }

      const targetMember = await tx.householdMember.findUnique({
        where: {
          householdId_userId: { householdId, userId: dto.newOwnerUserId },
        },
      });
      if (!targetMember) {
        throw new NotFoundException('Target user is not a member of this household');
      }

      await tx.householdMember.update({
        where: { id: currentOwner.id },
        data: { role: HouseholdRole.ADMIN },
      });

      const newOwner = await tx.householdMember.update({
        where: { id: targetMember.id },
        data: { role: HouseholdRole.OWNER },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: currentOwnerId,
          action: 'HOUSEHOLD_OWNERSHIP_TRANSFERRED',
          entityType: 'Household',
          entityId: householdId,
          metadata: {
            previousOwnerId: currentOwnerId,
            newOwnerUserId: dto.newOwnerUserId,
          },
        },
        tx,
      );

      emitHouseholdEvent(householdId, 'household.ownership.transferred', { entityId: dto.newOwnerUserId });
      return { transferred: true, newOwner };
    });
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HouseholdRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import {
  CurrentHousehold,
  HouseholdRoles,
  VerifiedHouseholdContext,
} from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  ChangeMemberRoleDto,
  CreateHouseholdDto,
  InviteMemberDto,
  RespondInvitationDto,
  TransferOwnershipDto,
  UpdateHouseholdDto,
} from './dto/households.dto';
import { HouseholdsService } from './households.service';

@ApiTags('Households')
@ApiBearerAuth()
@Controller('households')
export class HouseholdsController {
  constructor(private readonly householdsService: HouseholdsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new household (creator becomes OWNER)' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateHouseholdDto) {
    return this.householdsService.create(userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List households the authenticated user belongs to' })
  list(@CurrentUser('id') userId: string) {
    return this.householdsService.listForUser(userId);
  }

  @Get('invitations/pending')
  @ApiOperation({ summary: 'List pending invitations for the authenticated user' })
  listPendingForUser(@CurrentUser('email') email: string) {
    return this.householdsService.listPendingForUser(email);
  }

  @Post('invitations/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a household invitation using token' })
  acceptInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RespondInvitationDto,
  ) {
    return this.householdsService.acceptInvitation(user, dto);
  }

  @Post('invitations/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a household invitation using token' })
  rejectInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RespondInvitationDto,
  ) {
    return this.householdsService.rejectInvitation(user, dto);
  }

  @UseGuards(HouseholdGuard)
  @Get(':householdId')
  @ApiOperation({ summary: 'Get household details and member list' })
  getDetail(@Param('householdId', ParseUUIDPipe) householdId: string) {
    return this.householdsService.getDetail(householdId);
  }

  @UseGuards(HouseholdGuard)
  @HouseholdRoles(HouseholdRole.OWNER, HouseholdRole.ADMIN)
  @Patch(':householdId')
  @ApiOperation({ summary: 'Update household settings (OWNER/ADMIN)' })
  update(
    @Param('householdId', ParseUUIDPipe) householdId: string,
    @CurrentUser('id') actorUserId: string,
    @Body() dto: UpdateHouseholdDto,
  ) {
    return this.householdsService.update(householdId, actorUserId, dto);
  }

  @UseGuards(HouseholdGuard)
  @HttpCode(HttpStatus.OK)
  @Post(':householdId/switch')
  @ApiOperation({ summary: 'Switch active household for current user' })
  switchActive(
    @CurrentUser('id') userId: string,
    @Param('householdId', ParseUUIDPipe) householdId: string,
  ) {
    return this.householdsService.switchActive(userId, householdId);
  }

  @UseGuards(HouseholdGuard)
  @HouseholdRoles(HouseholdRole.OWNER, HouseholdRole.ADMIN)
  @Post(':householdId/invitations')
  @ApiOperation({ summary: 'Invite a member to the household (OWNER/ADMIN)' })
  inviteMember(
    @Param('householdId', ParseUUIDPipe) householdId: string,
    @CurrentUser('id') actorUserId: string,
    @Body() dto: InviteMemberDto,
  ) {
    return this.householdsService.inviteMember(householdId, actorUserId, dto);
  }

  @UseGuards(HouseholdGuard)
  @HouseholdRoles(HouseholdRole.OWNER, HouseholdRole.ADMIN)
  @Get(':householdId/invitations')
  @ApiOperation({ summary: 'List household invitations (OWNER/ADMIN)' })
  listInvitations(@Param('householdId', ParseUUIDPipe) householdId: string) {
    return this.householdsService.listInvitations(householdId);
  }

  @UseGuards(HouseholdGuard)
  @HouseholdRoles(HouseholdRole.OWNER, HouseholdRole.ADMIN)
  @Delete(':householdId/invitations/:invitationId')
  @ApiOperation({ summary: 'Revoke a pending household invitation' })
  revokeInvitation(
    @Param('householdId', ParseUUIDPipe) householdId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser('id') actorUserId: string,
  ) {
    return this.householdsService.revokeInvitation(
      householdId,
      actorUserId,
      invitationId,
    );
  }

  @UseGuards(HouseholdGuard)
  @HouseholdRoles(HouseholdRole.OWNER)
  @Patch(':householdId/members/:userId/role')
  @ApiOperation({ summary: 'Change a member role (OWNER only)' })
  changeMemberRole(
    @Param('householdId', ParseUUIDPipe) householdId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
    @CurrentUser('id') actorUserId: string,
    @Body() dto: ChangeMemberRoleDto,
  ) {
    return this.householdsService.changeMemberRole(
      householdId,
      actorUserId,
      targetUserId,
      dto,
    );
  }

  @UseGuards(HouseholdGuard)
  @Delete(':householdId/members/:userId')
  @ApiOperation({ summary: 'Remove a member or leave household' })
  removeMember(
    @Param('householdId', ParseUUIDPipe) householdId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
    @CurrentHousehold() ctx: VerifiedHouseholdContext,
  ) {
    return this.householdsService.removeMember(
      householdId,
      ctx.userId,
      ctx.role,
      targetUserId,
    );
  }

  @UseGuards(HouseholdGuard)
  @HouseholdRoles(HouseholdRole.OWNER)
  @HttpCode(HttpStatus.OK)
  @Post(':householdId/transfer-ownership')
  @ApiOperation({ summary: 'Transfer household ownership to another member' })
  transferOwnership(
    @Param('householdId', ParseUUIDPipe) householdId: string,
    @CurrentUser('id') ownerId: string,
    @Body() dto: TransferOwnershipDto,
  ) {
    return this.householdsService.transferOwnership(householdId, ownerId, dto);
  }
}

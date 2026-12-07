import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Delete,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  NotificationQueryDto,
  RegisterPushSubscriptionDto,
  RemovePushSubscriptionDto,
  UpdateNotificationPreferencesDto,
} from './dto/notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List household notifications' })
  list(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Query() query: NotificationQueryDto,
  ) {
    return this.notificationsService.list(householdId, userId, query);
  }

  @Patch(':notificationId/read')
  @ApiOperation({ summary: 'Mark a notification as read' })
  markRead(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('notificationId', ParseUUIDPipe) notificationId: string,
  ) {
    return this.notificationsService.markRead(
      householdId,
      userId,
      notificationId,
    );
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark all unread notifications as read' })
  markAllRead(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationsService.markAllRead(householdId, userId);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get user notification preferences for active household' })
  getPreferences(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationsService.getPreferences(householdId, userId);
  }

  @Put('preferences')
  @ApiOperation({ summary: 'Update notification preferences' })
  updatePreferences(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notificationsService.updatePreferences(householdId, userId, dto);
  }

  @Post('evaluate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Evaluate expiry, low-stock, and restock notification rules' })
  evaluate(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationsService.evaluateAndGenerate(householdId, userId);
  }

  @Get('push/vapid-key')
  @ApiOperation({ summary: 'Get VAPID public key for Web Push (null when disabled)' })
  getVapidKey() {
    return this.notificationsService.getVapidPublicKey();
  }

  @Post('push-subscriptions')
  @ApiOperation({ summary: 'Register a Web Push subscription for the current user' })
  registerPushSubscription(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: RegisterPushSubscriptionDto,
  ) {
    return this.notificationsService.registerPushSubscription(
      householdId,
      userId,
      dto,
    );
  }

  @Delete('push-subscriptions')
  @ApiOperation({ summary: 'Remove Web Push subscription(s) for the current user' })
  removePushSubscription(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: RemovePushSubscriptionDto,
  ) {
    return this.notificationsService.removePushSubscription(
      householdId,
      userId,
      dto,
    );
  }
}

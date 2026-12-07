import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { EmailAdapter } from './workers/email.adapter';
import { PushAdapter } from './workers/push.adapter';
import { NotificationDeliveryService } from './workers/notification-delivery.service';
import { NotificationWorkerService } from './workers/notification-worker.service';

@Module({
  imports: [InventoryModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    EmailAdapter,
    PushAdapter,
    NotificationDeliveryService,
    NotificationWorkerService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}

import { Module } from '@nestjs/common';
import { InventoryCalculationService } from './inventory-calculation.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  controllers: [InventoryController],
  providers: [InventoryService, InventoryCalculationService],
  exports: [InventoryService, InventoryCalculationService],
})
export class InventoryModule {}

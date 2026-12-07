import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseBoolPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  AdjustLotDto,
  ConsumeItemDto,
  CreateItemDto,
  CreateLotDto,
  InventoryQueryDto,
  StockHistoryQueryDto,
  UpdateItemDto,
  UpdateLotDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('Inventory')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post('items')
  @ApiOperation({ summary: 'Create a pantry inventory item' })
  createItem(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateItemDto,
  ) {
    return this.inventoryService.createItem(householdId, userId, dto);
  }

  @Get('items')
  @ApiOperation({ summary: 'List inventory items with stock totals, search, and filters' })
  listItems(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: InventoryQueryDto,
  ) {
    return this.inventoryService.listItems(householdId, query);
  }

  @Get('categories')
  @ApiOperation({ summary: 'List distinct inventory categories in the household' })
  getCategories(@CurrentHousehold('householdId') householdId: string) {
    return this.inventoryService.getCategories(householdId);
  }

  @Get('low-stock')
  @ApiOperation({ summary: 'List items below minimum stock threshold' })
  getLowStock(@CurrentHousehold('householdId') householdId: string) {
    return this.inventoryService.getLowStock(householdId);
  }

  @Get('expiring')
  @ApiOperation({ summary: 'List expired and soon-to-expire inventory lots' })
  getExpiring(
    @CurrentHousehold('householdId') householdId: string,
    @Query('days', new ParseIntPipe({ optional: true })) days?: number,
  ) {
    return this.inventoryService.getExpiring(householdId, days ?? 7);
  }

  @Get('history')
  @ApiOperation({ summary: 'Get stock consumption, waste, purchase, and adjustment logs' })
  getHistory(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: StockHistoryQueryDto,
  ) {
    return this.inventoryService.getHistory(householdId, query);
  }

  @Get('items/:itemId')
  @ApiOperation({ summary: 'Get inventory item detail with FEFO-sorted lots' })
  getItem(
    @CurrentHousehold('householdId') householdId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.inventoryService.getItem(householdId, itemId);
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Update inventory item metadata' })
  updateItem(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateItemDto,
  ) {
    return this.inventoryService.updateItem(householdId, userId, itemId, dto);
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Safely delete or archive an inventory item' })
  deleteItem(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Query('force', new ParseBoolPipe({ optional: true })) force?: boolean,
    @Query('archive', new ParseBoolPipe({ optional: true })) archive?: boolean,
  ) {
    return this.inventoryService.deleteItem(householdId, userId, itemId, {
      force,
      archive,
    });
  }

  @Get('items/:itemId/lots')
  @ApiOperation({ summary: 'List inventory lots for an item in FEFO/FIFO order' })
  listLots(
    @CurrentHousehold('householdId') householdId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.inventoryService.listLotsForItem(householdId, itemId);
  }

  @Post('items/:itemId/lots')
  @ApiOperation({ summary: 'Add a new inventory lot for an item' })
  addLot(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: CreateLotDto,
  ) {
    return this.inventoryService.addLot(householdId, userId, itemId, dto);
  }

  @Post('items/:itemId/consume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Consume usable stock across lots using FEFO + FIFO fallback' })
  consumeItem(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: ConsumeItemDto,
  ) {
    return this.inventoryService.consumeItem(householdId, userId, itemId, dto);
  }

  @Patch('lots/:lotId')
  @ApiOperation({ summary: 'Update an inventory lot' })
  updateLot(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('lotId', ParseUUIDPipe) lotId: string,
    @Body() dto: UpdateLotDto,
  ) {
    return this.inventoryService.updateLot(householdId, userId, lotId, dto);
  }

  @Post('lots/:lotId/adjust')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Adjust lot stock (add, remove, waste, expired disposal)' })
  adjustLot(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('lotId', ParseUUIDPipe) lotId: string,
    @Body() dto: AdjustLotDto,
  ) {
    return this.inventoryService.adjustLot(householdId, userId, lotId, dto);
  }

  @Delete('lots/:lotId')
  @ApiOperation({ summary: 'Delete an inventory lot' })
  deleteLot(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('lotId', ParseUUIDPipe) lotId: string,
    @Query('force', new ParseBoolPipe({ optional: true })) force?: boolean,
  ) {
    return this.inventoryService.deleteLot(householdId, userId, lotId, force);
  }
}

import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import { PriceHistoryQueryDto, RecordPriceDto } from './dto/prices.dto';
import { PricesService } from './prices.service';

@ApiTags('Prices')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('prices')
export class PricesController {
  constructor(private readonly pricesService: PricesService) {}

  @Post()
  @ApiOperation({ summary: 'Record a product price observation for a store' })
  recordPrice(
    @CurrentHousehold('householdId') householdId: string,
    @Body() dto: RecordPriceDto,
  ) {
    return this.pricesService.recordPrice(householdId, dto);
  }

  @Get('items/:itemId/history')
  @ApiOperation({ summary: 'Get product price history across stores' })
  getHistory(
    @CurrentHousehold('householdId') householdId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Query() query: PriceHistoryQueryDto,
  ) {
    return this.pricesService.getItemPriceHistory(householdId, itemId, query);
  }

  @Get('items/:itemId/compare')
  @ApiOperation({ summary: 'Compare unit-normalized product prices across stores' })
  compareItem(
    @CurrentHousehold('householdId') householdId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.pricesService.compareItemPricesAcrossStores(householdId, itemId);
  }

  @Get('compare-list/:groceryListId')
  @ApiOperation({ summary: 'Estimate and compare grocery list basket cost across stores' })
  compareList(
    @CurrentHousehold('householdId') householdId: string,
    @Param('groceryListId', ParseUUIDPipe) groceryListId: string,
  ) {
    return this.pricesService.compareGroceryListCost(householdId, groceryListId);
  }
}

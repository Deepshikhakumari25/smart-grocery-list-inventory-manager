import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  CreateAisleDto,
  CreateStoreDto,
  MapStoreItemAisleDto,
  UpdateAisleDto,
  UpdateStoreDto,
} from './dto/stores.dto';
import { StoresService } from './stores.service';

@ApiTags('Stores')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('stores')
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Post()
  @ApiOperation({ summary: 'Create a store for price & aisle tracking' })
  createStore(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateStoreDto,
  ) {
    return this.storesService.createStore(householdId, userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List household stores' })
  listStores(@CurrentHousehold('householdId') householdId: string) {
    return this.storesService.listStores(householdId);
  }

  @Get(':storeId')
  @ApiOperation({ summary: 'Get store details, aisles, and item mappings' })
  getStore(
    @CurrentHousehold('householdId') householdId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    return this.storesService.getStore(householdId, storeId);
  }

  @Patch(':storeId')
  @ApiOperation({ summary: 'Update a store' })
  updateStore(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: UpdateStoreDto,
  ) {
    return this.storesService.updateStore(householdId, userId, storeId, dto);
  }

  @Delete(':storeId')
  @ApiOperation({ summary: 'Delete a store' })
  deleteStore(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    return this.storesService.deleteStore(householdId, userId, storeId);
  }

  @Post(':storeId/aisles')
  @ApiOperation({ summary: 'Create an aisle in a store' })
  createAisle(
    @CurrentHousehold('householdId') householdId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: CreateAisleDto,
  ) {
    return this.storesService.createAisle(householdId, storeId, dto);
  }

  @Patch(':storeId/aisles/:aisleId')
  @ApiOperation({ summary: 'Update a store aisle' })
  updateAisle(
    @CurrentHousehold('householdId') householdId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('aisleId', ParseUUIDPipe) aisleId: string,
    @Body() dto: UpdateAisleDto,
  ) {
    return this.storesService.updateAisle(householdId, storeId, aisleId, dto);
  }

  @Delete(':storeId/aisles/:aisleId')
  @ApiOperation({ summary: 'Delete a store aisle' })
  deleteAisle(
    @CurrentHousehold('householdId') householdId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('aisleId', ParseUUIDPipe) aisleId: string,
  ) {
    return this.storesService.deleteAisle(householdId, storeId, aisleId);
  }

  @Put(':storeId/items/:itemId/aisle')
  @ApiOperation({ summary: 'Map an inventory item to a store aisle' })
  mapItemToAisle(
    @CurrentHousehold('householdId') householdId: string,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: MapStoreItemAisleDto,
  ) {
    return this.storesService.mapItemToAisle(householdId, storeId, itemId, dto);
  }
}

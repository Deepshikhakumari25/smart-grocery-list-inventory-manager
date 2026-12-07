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
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  AddGroceryEntryDto,
  BulkReceiveGroceryDto,
  CheckGroceryEntryDto,
  CreateGroceryListDto,
  GroceryListDetailQueryDto,
  GroceryListQueryDto,
  QuickAddGroceryEntryDto,
  ReceiveGroceryEntryDto,
  UpdateGroceryEntryDto,
  UpdateGroceryListDto,
} from './dto/grocery-lists.dto';
import { GroceryListsService } from './grocery-lists.service';

@ApiTags('Grocery Lists')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('grocery-lists')
export class GroceryListsController {
  constructor(private readonly groceryListsService: GroceryListsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a grocery list' })
  createList(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateGroceryListDto,
  ) {
    return this.groceryListsService.createList(householdId, userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List household grocery lists' })
  listLists(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: GroceryListQueryDto,
  ) {
    return this.groceryListsService.listLists(householdId, query);
  }

  @Get('search-products')
  @ApiOperation({ summary: 'Search household inventory products to add to a grocery list' })
  searchProducts(
    @CurrentHousehold('householdId') householdId: string,
    @Query('q') q = '',
  ) {
    return this.groceryListsService.searchProducts(householdId, q);
  }

  @Get(':listId')
  @ApiOperation({ summary: 'Get grocery list entries with category, aisle, or status grouping' })
  getListDetail(
    @CurrentHousehold('householdId') householdId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Query() query: GroceryListDetailQueryDto,
  ) {
    return this.groceryListsService.getListDetail(householdId, listId, query);
  }

  @Patch(':listId')
  @ApiOperation({ summary: 'Rename or update grocery list status' })
  updateList(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() dto: UpdateGroceryListDto,
  ) {
    return this.groceryListsService.updateList(householdId, userId, listId, dto);
  }

  @Delete(':listId')
  @ApiOperation({ summary: 'Delete a grocery list' })
  deleteList(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
  ) {
    return this.groceryListsService.deleteList(householdId, userId, listId);
  }

  @Post(':listId/entries')
  @ApiOperation({ summary: 'Add an entry to a grocery list with duplicate prevention' })
  addEntry(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() dto: AddGroceryEntryDto,
  ) {
    return this.groceryListsService.addEntry(householdId, userId, listId, dto);
  }

  @Post(':listId/quick-add')
  @ApiOperation({ summary: 'Quick-add an item by text (auto-matches household product)' })
  quickAdd(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() dto: QuickAddGroceryEntryDto,
  ) {
    return this.groceryListsService.quickAdd(householdId, userId, listId, dto);
  }

  @Patch(':listId/entries/:entryId')
  @ApiOperation({ summary: 'Edit a grocery list entry' })
  updateEntry(
    @CurrentHousehold('householdId') householdId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: UpdateGroceryEntryDto,
  ) {
    return this.groceryListsService.updateEntry(householdId, listId, entryId, dto);
  }

  @Delete(':listId/entries/:entryId')
  @ApiOperation({ summary: 'Remove an entry from a grocery list' })
  removeEntry(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ) {
    return this.groceryListsService.removeEntry(
      householdId,
      userId,
      listId,
      entryId,
    );
  }

  @Patch(':listId/entries/:entryId/check')
  @ApiOperation({ summary: 'Check or uncheck a grocery entry (does not modify inventory)' })
  checkEntry(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: CheckGroceryEntryDto,
  ) {
    return this.groceryListsService.checkEntry(
      householdId,
      userId,
      listId,
      entryId,
      dto,
    );
  }

  @Post(':listId/entries/:entryId/receive')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm purchase of a grocery entry and receive into inventory' })
  receiveEntry(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: ReceiveGroceryEntryDto,
  ) {
    return this.groceryListsService.receiveEntryPurchase(
      householdId,
      userId,
      listId,
      entryId,
      dto,
    );
  }

  @Post(':listId/receive-purchased')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Receive all checked/selected grocery entries into inventory' })
  bulkReceive(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() dto: BulkReceiveGroceryDto,
  ) {
    return this.groceryListsService.bulkReceivePurchased(
      householdId,
      userId,
      listId,
      dto,
    );
  }
}

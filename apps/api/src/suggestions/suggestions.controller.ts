import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  ApplySuggestionsToListDto,
  RestockPredictionQueryDto,
} from './dto/suggestions.dto';
import { SuggestionsService } from './suggestions.service';

@ApiTags('Suggestions')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('suggestions')
export class SuggestionsController {
  constructor(private readonly suggestionsService: SuggestionsService) {}

  @Get('low-stock')
  @ApiOperation({ summary: 'Get smart low-stock restock suggestions' })
  getLowStock(@CurrentHousehold('householdId') householdId: string) {
    return this.suggestionsService.getLowStock(householdId);
  }

  @Get('expiring')
  @ApiOperation({ summary: 'Get expiry alert buckets (expired, 1d, 3d, 7d)' })
  getExpiring(@CurrentHousehold('householdId') householdId: string) {
    return this.suggestionsService.getExpiring(householdId);
  }

  @Get('restock-predictions')
  @ApiOperation({ summary: 'Predict restock dates and quantities from consumption history' })
  getRestockPredictions(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: RestockPredictionQueryDto,
  ) {
    return this.suggestionsService.getRestockPredictions(householdId, query);
  }

  @Get('recipes')
  @ApiOperation({ summary: 'Suggest recipes ranked by pantry readiness and expiring stock' })
  getRecipes(@CurrentHousehold('householdId') householdId: string) {
    return this.suggestionsService.getRecipeSuggestions(householdId);
  }

  @Post('apply-to-grocery-list')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Add low-stock suggestions to a grocery list without duplicates' })
  applyToGroceryList(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: ApplySuggestionsToListDto,
  ) {
    return this.suggestionsService.applyLowStockToGroceryList(
      householdId,
      userId,
      dto,
    );
  }
}

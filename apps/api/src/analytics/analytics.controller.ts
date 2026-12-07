import {
  Controller,
  Get,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import { AnalyticsService } from './analytics.service';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get household pantry, expiry, grocery, and spend KPIs' })
  getOverview(
    @CurrentHousehold('householdId') householdId: string,
    @Query('days', new ParseIntPipe({ optional: true })) days?: number,
  ) {
    return this.analyticsService.getOverview(householdId, days ?? 30);
  }

  @Get('consumption')
  @ApiOperation({ summary: 'Get consumption and waste analytics over time window' })
  getConsumption(
    @CurrentHousehold('householdId') householdId: string,
    @Query('days', new ParseIntPipe({ optional: true })) days?: number,
  ) {
    return this.analyticsService.getConsumptionTrends(householdId, days ?? 30);
  }

  @Get('spend')
  @ApiOperation({ summary: 'Get recorded spend broken down by store and category' })
  getSpend(
    @CurrentHousehold('householdId') householdId: string,
    @Query('days', new ParseIntPipe({ optional: true })) days?: number,
  ) {
    return this.analyticsService.getSpendBreakdown(householdId, days ?? 30);
  }

  @Get('categories')
  @ApiOperation({ summary: 'Get item and stock summary grouped by category' })
  getCategories(@CurrentHousehold('householdId') householdId: string) {
    return this.analyticsService.getCategoryBreakdown(householdId);
  }
}

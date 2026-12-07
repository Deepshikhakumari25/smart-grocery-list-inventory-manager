import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { HouseholdGuard } from '../common/guards/household.guard';
import { ActivityService } from './activity.service';

class ActivityQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  action?: string;
}

@ApiTags('Activity')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('activity')
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  @ApiOperation({ summary: 'List household activity audit logs' })
  list(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: ActivityQueryDto,
  ) {
    return this.activityService.list(householdId, query);
  }
}

import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import { BarcodeService } from './barcode.service';
import { BarcodeCorrectionDto } from './dto/barcode.dto';

@ApiTags('Barcode')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('barcode')
export class BarcodeController {
  constructor(private readonly barcodeService: BarcodeService) {}

  @Get('lookup/:code')
  @ApiOperation({
    summary: 'Validate and look up EAN-13, UPC-A, or EAN-8 barcode (local -> cache -> external -> manual fallback)',
  })
  lookup(
    @CurrentHousehold('householdId') householdId: string,
    @Param('code') code: string,
  ) {
    return this.barcodeService.lookup(householdId, code);
  }

  @Put(':code/correction')
  @ApiOperation({ summary: 'Manually correct or register a barcode product mapping' })
  correctOrRegister(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('code') code: string,
    @Body() dto: BarcodeCorrectionDto,
  ) {
    return this.barcodeService.correctOrRegister(householdId, userId, code, dto);
  }
}

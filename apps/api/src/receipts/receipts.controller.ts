import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  ConfirmReceiptDto,
  CreateManualReceiptDto,
  ReceiptQueryDto,
  UpdateReceiptDraftDto,
  UpdateReceiptLinesDto,
} from './dto/receipts.dto';
import { ReceiptsService } from './receipts.service';

@ApiTags('Receipt Import')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('import/receipts')
export class ReceiptsController {
  constructor(private readonly receiptsService: ReceiptsService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 12 * 1024 * 1024 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        storeId: { type: 'string', format: 'uuid' },
      },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload a receipt file for OCR extraction (saved as DRAFT for review)' })
  uploadReceipt(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('storeId') storeId?: string,
  ) {
    return this.receiptsService.uploadReceipt(householdId, userId, file, storeId);
  }

  @Post('manual')
  @ApiOperation({ summary: 'Create a manual receipt draft without OCR' })
  createManual(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateManualReceiptDto,
  ) {
    return this.receiptsService.createManualReceipt(householdId, userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List household receipt imports' })
  list(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: ReceiptQueryDto,
  ) {
    return this.receiptsService.listReceipts(householdId, query);
  }

  @Get(':receiptId')
  @ApiOperation({ summary: 'Get receipt import draft/confirmed details and lines' })
  getDetail(
    @CurrentHousehold('householdId') householdId: string,
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
  ) {
    return this.receiptsService.getReceipt(householdId, receiptId);
  }

  @Patch(':receiptId')
  @ApiOperation({ summary: 'Update draft receipt metadata (store, date, total)' })
  updateDraft(
    @CurrentHousehold('householdId') householdId: string,
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Body() dto: UpdateReceiptDraftDto,
  ) {
    return this.receiptsService.updateDraft(householdId, receiptId, dto);
  }

  @Put(':receiptId/lines')
  @ApiOperation({ summary: 'Review and update extracted receipt lines prior to confirmation' })
  replaceLines(
    @CurrentHousehold('householdId') householdId: string,
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Body() dto: UpdateReceiptLinesDto,
  ) {
    return this.receiptsService.replaceLines(householdId, receiptId, dto);
  }

  @Post(':receiptId/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm reviewed receipt lines into inventory lots and price history' })
  confirmReceipt(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Body() dto: ConfirmReceiptDto,
  ) {
    return this.receiptsService.confirmReceipt(
      householdId,
      userId,
      receiptId,
      dto,
    );
  }
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReceiptConfirmationStatus, Unit } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

export class ReceiptLineInputDto {
  @ApiProperty({ example: 'Whole Milk' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  productName!: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  quantity?: number;

  @ApiPropertyOptional({ enum: Unit, default: Unit.PIECE })
  @IsOptional()
  @IsEnum(Unit)
  unit?: Unit;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  totalPrice?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  matchedItemId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiryAt?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  included?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  rawText?: string;
}

export class CreateManualReceiptDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({ example: 'FreshMart Superstore' })
  @IsOptional()
  @IsString()
  @MaxLength(140)
  storeNameRaw?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  receiptDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  totalAmount?: number;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @ApiProperty({ type: [ReceiptLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineInputDto)
  lines!: ReceiptLineInputDto[];
}

export class UpdateReceiptDraftDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(140)
  storeNameRaw?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  receiptDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  totalAmount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;
}

export class UpdateReceiptLinesDto {
  @ApiProperty({ type: [ReceiptLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineInputDto)
  lines!: ReceiptLineInputDto[];
}

export class ConfirmReceiptDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Create new inventory items for unmatched included lines',
  })
  @IsOptional()
  @IsBoolean()
  createMissingItems?: boolean;
}

export class ReceiptQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ReceiptConfirmationStatus })
  @IsOptional()
  @IsEnum(ReceiptConfirmationStatus)
  confirmationStatus?: ReceiptConfirmationStatus;
}

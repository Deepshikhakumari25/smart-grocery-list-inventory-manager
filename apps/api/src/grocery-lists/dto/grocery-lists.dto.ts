import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  GroceryEntrySource,
  GroceryEntryStatus,
  GroceryListStatus,
  Unit,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

export class CreateGroceryListDto {
  @ApiProperty({ example: 'Weekly Essentials' })
  @IsString()
  @MinLength(1)
  @MaxLength(140)
  name!: string;
}

export class UpdateGroceryListDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(140)
  name?: string;

  @ApiPropertyOptional({ enum: GroceryListStatus })
  @IsOptional()
  @IsEnum(GroceryListStatus)
  status?: GroceryListStatus;
}

export class GroceryListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: GroceryListStatus })
  @IsOptional()
  @IsEnum(GroceryListStatus)
  status?: GroceryListStatus;
}

export class AddGroceryEntryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  itemId?: string;

  @ApiPropertyOptional({ example: 'Paper Towels' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customText?: string;

  @ApiPropertyOptional({ example: 'Household' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @ApiPropertyOptional({ example: 2, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  quantity?: number;

  @ApiPropertyOptional({ enum: Unit })
  @IsOptional()
  @IsEnum(Unit)
  unit?: Unit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  neededBy?: string;

  @ApiPropertyOptional({ enum: GroceryEntrySource, default: GroceryEntrySource.MANUAL })
  @IsOptional()
  @IsEnum(GroceryEntrySource)
  source?: GroceryEntrySource;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'If true, merge quantity into existing pending entry instead of failing with 409',
  })
  @IsOptional()
  @IsBoolean()
  mergeDuplicates?: boolean;
}

export class QuickAddGroceryEntryDto {
  @ApiProperty({ example: 'Whole Milk' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  text!: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  quantity?: number;

  @ApiPropertyOptional({ enum: Unit })
  @IsOptional()
  @IsEnum(Unit)
  unit?: Unit;
}

export class UpdateGroceryEntryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customText?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  quantity?: number;

  @ApiPropertyOptional({ enum: Unit })
  @IsOptional()
  @IsEnum(Unit)
  unit?: Unit;

  @ApiPropertyOptional({ enum: GroceryEntryStatus })
  @IsOptional()
  @IsEnum(GroceryEntryStatus)
  status?: GroceryEntryStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  neededBy?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;
}

export class CheckGroceryEntryDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  checked!: boolean;
}

export class ReceiveGroceryEntryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  quantity?: number;

  @ApiPropertyOptional({ enum: Unit })
  @IsOptional()
  @IsEnum(Unit)
  unit?: Unit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiryAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;

  @ApiPropertyOptional({
    description: 'If entry has no linked itemId, create an inventory Item automatically when true',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  createItemIfMissing?: boolean;
}

export class BulkReceiveGroceryDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  entryIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;
}

export class GroceryListDetailQueryDto {
  @ApiPropertyOptional({ enum: ['category', 'aisle', 'status'], default: 'category' })
  @IsOptional()
  @IsIn(['category', 'aisle', 'status'])
  groupBy?: 'category' | 'aisle' | 'status';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;
}

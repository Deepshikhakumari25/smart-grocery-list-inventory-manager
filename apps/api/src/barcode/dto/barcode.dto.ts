import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Unit } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class BarcodeCorrectionDto {
  @ApiProperty({ example: 'Organic Rolled Oats' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional({ example: 'Quaker' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @ApiPropertyOptional({ example: 'Grains' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @ApiPropertyOptional({ enum: Unit, default: Unit.PACK })
  @IsOptional()
  @IsEnum(Unit)
  defaultUnit?: Unit;

  @ApiPropertyOptional({
    default: false,
    description: 'Also create or update this barcode item in active household inventory',
  })
  @IsOptional()
  @IsBoolean()
  upsertHouseholdItem?: boolean;
}

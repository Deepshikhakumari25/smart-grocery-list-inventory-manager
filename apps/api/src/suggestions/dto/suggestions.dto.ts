import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class RestockPredictionQueryDto {
  @ApiPropertyOptional({ default: 30, minimum: 3, maximum: 180 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(180)
  lookbackDays: number = 30;

  @ApiPropertyOptional({ default: 7, minimum: 1, maximum: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  coverDays: number = 7;
}

export class ApplySuggestionsToListDto {
  @ApiProperty()
  @IsUUID()
  groceryListId!: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Specific itemIds to apply; if omitted, applies all low-stock suggestions',
  })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  itemIds?: string[];
}

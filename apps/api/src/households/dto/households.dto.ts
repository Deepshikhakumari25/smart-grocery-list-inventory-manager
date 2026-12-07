import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HouseholdRole } from '@prisma/client';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateHouseholdDto {
  @ApiProperty({ example: 'Sharma Family Kitchen' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Asia/Kolkata', default: 'UTC' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ example: 'INR', default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;
}

export class UpdateHouseholdDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;
}

export class InviteMemberDto {
  @ApiProperty({ example: 'roommate@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiPropertyOptional({ enum: ['ADMIN', 'MEMBER'], default: 'MEMBER' })
  @IsOptional()
  @IsEnum(HouseholdRole)
  role: HouseholdRole = HouseholdRole.MEMBER;

  @ApiPropertyOptional({ default: 7, minimum: 1, maximum: 30 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  expiresInDays: number = 7;
}

export class RespondInvitationDto {
  @ApiProperty({ description: 'Raw invitation token received by invitee' })
  @IsString()
  @MinLength(16)
  token!: string;
}

export class ChangeMemberRoleDto {
  @ApiProperty({ enum: ['ADMIN', 'MEMBER'] })
  @IsEnum(HouseholdRole)
  role!: HouseholdRole;
}

export class TransferOwnershipDto {
  @ApiProperty()
  @IsUUID()
  newOwnerUserId!: string;
}

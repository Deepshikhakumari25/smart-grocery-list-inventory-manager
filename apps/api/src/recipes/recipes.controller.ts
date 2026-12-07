import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CurrentHousehold } from '../common/decorators/household.decorator';
import { HouseholdGuard } from '../common/guards/household.guard';
import {
  AddRecipeToGroceryListDto,
  CreateRecipeDto,
  RecipeQueryDto,
  UpdateRecipeDto,
} from './dto/recipes.dto';
import { RecipesService } from './recipes.service';

@ApiTags('Recipes')
@ApiBearerAuth()
@ApiHeader({ name: 'x-household-id', required: false })
@UseGuards(HouseholdGuard)
@Controller('recipes')
export class RecipesController {
  constructor(private readonly recipesService: RecipesService) {}

  @Post()
  @ApiOperation({ summary: 'Create a household recipe with ingredients' })
  create(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateRecipeDto,
  ) {
    return this.recipesService.create(householdId, userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List household recipes' })
  list(
    @CurrentHousehold('householdId') householdId: string,
    @Query() query: RecipeQueryDto,
  ) {
    return this.recipesService.list(householdId, query);
  }

  @Get(':recipeId')
  @ApiOperation({ summary: 'Get recipe details' })
  getDetail(
    @CurrentHousehold('householdId') householdId: string,
    @Param('recipeId', ParseUUIDPipe) recipeId: string,
  ) {
    return this.recipesService.getDetail(householdId, recipeId);
  }

  @Patch(':recipeId')
  @ApiOperation({ summary: 'Update a recipe' })
  update(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('recipeId', ParseUUIDPipe) recipeId: string,
    @Body() dto: UpdateRecipeDto,
  ) {
    return this.recipesService.update(householdId, userId, recipeId, dto);
  }

  @Delete(':recipeId')
  @ApiOperation({ summary: 'Delete a recipe' })
  delete(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('recipeId', ParseUUIDPipe) recipeId: string,
  ) {
    return this.recipesService.delete(householdId, userId, recipeId);
  }

  @Get(':recipeId/availability')
  @ApiOperation({ summary: 'Check usable pantry stock vs scaled recipe ingredients' })
  checkAvailability(
    @CurrentHousehold('householdId') householdId: string,
    @Param('recipeId', ParseUUIDPipe) recipeId: string,
    @Query('servings', new ParseIntPipe({ optional: true })) servings?: number,
  ) {
    return this.recipesService.checkAvailability(householdId, recipeId, servings);
  }

  @Post(':recipeId/add-to-grocery-list')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Add missing recipe ingredients to a grocery list' })
  addMissingToGroceryList(
    @CurrentHousehold('householdId') householdId: string,
    @CurrentUser('id') userId: string,
    @Param('recipeId', ParseUUIDPipe) recipeId: string,
    @Body() dto: AddRecipeToGroceryListDto,
  ) {
    return this.recipesService.addMissingToGroceryList(
      householdId,
      userId,
      recipeId,
      dto,
    );
  }
}

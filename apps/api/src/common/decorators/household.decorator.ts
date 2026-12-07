import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { HouseholdRole } from '@prisma/client';

export const HOUSEHOLD_ROLES_KEY = 'householdRoles';
export const HouseholdRoles = (...roles: HouseholdRole[]) =>
  SetMetadata(HOUSEHOLD_ROLES_KEY, roles);

export interface VerifiedHouseholdContext {
  householdId: string;
  userId: string;
  role: HouseholdRole;
}

export const CurrentHousehold = createParamDecorator(
  (data: keyof VerifiedHouseholdContext | undefined, ctx: ExecutionContext) => {
    const request = ctx
      .switchToHttp()
      .getRequest<{ householdContext?: VerifiedHouseholdContext }>();
    const householdContext = request.householdContext;
    if (!householdContext) return undefined;
    return data ? householdContext[data] : householdContext;
  },
);

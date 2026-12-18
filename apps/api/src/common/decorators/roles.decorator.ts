import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '@propnexa/shared';

export const ROLES_KEY = 'pnx:roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

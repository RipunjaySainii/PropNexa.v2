import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'pnx:isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

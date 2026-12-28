import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Ruta dostupna bez JWT (health, login/register, dev smoke). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
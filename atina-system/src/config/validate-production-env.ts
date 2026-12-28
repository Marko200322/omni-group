const DEV_JWT_PLACEHOLDER = 'change-me-min-32-chars-for-development-only';

export function validateProductionEnv(): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  const jwt = process.env.JWT_SECRET?.trim();
  if (!jwt || jwt.length < 32) {
    throw new Error(
      'JWT_SECRET must be set and at least 32 characters when NODE_ENV=production.'
    );
  }
  if (jwt === DEV_JWT_PLACEHOLDER) {
    throw new Error('JWT_SECRET must not use the development placeholder in production.');
  }

  const cors = process.env.CORS_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean);
  if (!cors?.length) {
    throw new Error(
      'CORS_ORIGINS must list at least one origin (comma-separated) when NODE_ENV=production.'
    );
  }

  if (process.env.TYPEORM_SYNC === 'true') {
    throw new Error(
      'TYPEORM_SYNC must not be "true" when NODE_ENV=production (use migrations only).'
    );
  }

  const pgUser = process.env.POSTGRES_USER?.trim();
  const pgPass = process.env.POSTGRES_PASSWORD?.trim();
  if (!pgUser || pgUser === 'atina') {
    throw new Error(
      'POSTGRES_USER must be set to a non-default value when NODE_ENV=production.'
    );
  }
  if (!pgPass || pgPass === 'atina') {
    throw new Error(
      'POSTGRES_PASSWORD must be set and must not use the development default when NODE_ENV=production.'
    );
  }
}

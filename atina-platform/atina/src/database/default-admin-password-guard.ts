import bcrypt from 'bcryptjs';
import { query } from './connection';
import logger from '../utils/logger';

/**
 * Committed ADMIN_PASSWORD defaults. The env guard stops new seeds with them, but `seed` only runs once,
 * so an admin row hashed from one of these before the guard existed would keep working in production.
 */
export const DEFAULT_ADMIN_PASSWORDS: readonly string[] = ['Admin@123456', 'change-me-strong-admin-password'];

export async function findAdminsWithDefaultPassword(): Promise<string[]> {
  const result = await query<{ email: string; password_hash: string | null }>(
    `SELECT email, password_hash FROM users WHERE role = 'admin' AND password_hash IS NOT NULL`
  );
  const hits: string[] = [];
  for (const row of result?.rows ?? []) {
    if (!row.password_hash) continue;
    for (const candidate of DEFAULT_ADMIN_PASSWORDS) {
      const matches = await bcrypt.compare(candidate, row.password_hash).catch(() => false);
      if (matches) {
        hits.push(row.email);
        break;
      }
    }
  }
  return hits;
}

export async function assertNoDefaultAdminPassword(): Promise<void> {
  let hits: string[];
  try {
    hits = await findAdminsWithDefaultPassword();
  } catch (error) {
    logger.warn('Default admin password check skipped (users table not readable)', {
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  if (hits.length === 0) return;
  throw new Error(
    [
      'Refusing to start with NODE_ENV=production: admin account(s) still use a repository default password:',
      ...hits.map((email) => `  - ${email}`),
      'Set a strong ADMIN_PASSWORD in atina-platform/atina/.env.docker.prod, run the seed once to reset the admin',
      'password (docker compose ... --profile setup run --rm seed), then start again. See docs/DEPLOY-NEW-SERVER.md, section 6.',
    ].join('\n')
  );
}

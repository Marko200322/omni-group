import fs from 'fs';
import path from 'path';

export const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
export const DOWN_MIGRATIONS_DIR = path.join(MIGRATIONS_DIR, 'down');
export const DOWN_SUFFIX = '.down.sql';

/** First migration that ships with a down script; older ones roll back only through a backup restore. */
export const FIRST_REVERSIBLE_MIGRATION = '060';

export type RollbackTarget = { to: string } | { steps: number };

export interface RollbackPlan {
  /** Newest first: the order the down scripts run in. */
  versions: string[];
  missingDown: string[];
}

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export function listUpVersions(dir: string = MIGRATIONS_DIR): string[] {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.replace(/\.sql$/, ''))
    .sort();
}

export function listDownVersions(dir: string = DOWN_MIGRATIONS_DIR): Set<string> {
  if (!fs.existsSync(dir)) return new Set();
  return new Set(
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(DOWN_SUFFIX))
      .map((f) => f.slice(0, -DOWN_SUFFIX.length))
  );
}

export function planRollback(applied: string[], downAvailable: Set<string>, target: RollbackTarget): RollbackPlan {
  const newestFirst = [...applied].sort().reverse();
  let versions: string[];
  if ('to' in target) {
    if (!newestFirst.includes(target.to)) {
      throw new Error(`Target ${target.to} is not an applied migration`);
    }
    versions = newestFirst.filter((v) => v > target.to);
  } else {
    if (!Number.isInteger(target.steps) || target.steps < 1) {
      throw new Error('steps must be a positive integer');
    }
    versions = newestFirst.slice(0, target.steps);
  }
  return { versions, missingDown: versions.filter((v) => !downAvailable.has(v)) };
}

export async function rollbackMigrations(
  client: Queryable,
  opts: { target: RollbackTarget; dryRun?: boolean; downDir?: string; log?: (msg: string) => void }
): Promise<{ rolledBack: string[]; plan: RollbackPlan }> {
  const log = opts.log ?? (() => undefined);
  const downDir = opts.downDir ?? DOWN_MIGRATIONS_DIR;
  const { rows } = await client.query('SELECT version FROM schema_migrations');
  const applied = rows.map((r) => String(r.version));
  const plan = planRollback(applied, listDownVersions(downDir), opts.target);

  if (plan.missingDown.length > 0) {
    throw new Error(
      `No down script for ${plan.missingDown.join(', ')}. ` +
        'Roll these back by restoring the pre-deploy backup (scripts/vps-atina-migration-rollback.sh restore).'
    );
  }
  if (plan.versions.length === 0) {
    log('Nothing to roll back');
    return { rolledBack: [], plan };
  }
  if (opts.dryRun) {
    log(`Dry run, would roll back: ${plan.versions.join(', ')}`);
    return { rolledBack: [], plan };
  }

  const rolledBack: string[] = [];
  for (const version of plan.versions) {
    const sql = fs.readFileSync(path.join(downDir, `${version}${DOWN_SUFFIX}`), 'utf-8');
    log(`Rolling back ${version}`);
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('DELETE FROM schema_migrations WHERE version = $1', [version]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(
        `Rollback of ${version} failed and was undone: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    rolledBack.push(version);
  }
  return { rolledBack, plan };
}

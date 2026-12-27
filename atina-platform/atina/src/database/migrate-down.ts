import { getClient, closePool, testConnection } from './connection';
import { rollbackMigrations, RollbackTarget } from './migration-rollback';
import logger from '../utils/logger';

function parseArgs(argv: string[]): { target: RollbackTarget; dryRun: boolean } {
  let to: string | undefined;
  let steps: number | undefined;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--to') to = argv[++i];
    else if (arg === '--steps') steps = Number(argv[++i]);
    else if (arg === '--dry-run') dryRun = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if ((to === undefined) === (steps === undefined)) {
    throw new Error('Usage: migrate-down (--to <version> | --steps <n>) [--dry-run]');
  }
  return { target: to !== undefined ? { to } : { steps: steps as number }, dryRun };
}

async function main(): Promise<void> {
  const { target, dryRun } = parseArgs(process.argv.slice(2));
  if (!(await testConnection())) {
    throw new Error('Cannot connect to database');
  }
  const client = await getClient();
  try {
    const { rolledBack, plan } = await rollbackMigrations(client, {
      target,
      dryRun,
      log: (msg) => logger.info(msg),
    });
    const summary = dryRun ? `planned=${plan.versions.join(',') || '-'}` : `rolled_back=${rolledBack.join(',') || '-'}`;
    console.log(`MIGRATE_DOWN_OK ${summary}`);
  } finally {
    client.release();
    await closePool();
  }
}

main().catch((err) => {
  console.error(`MIGRATE_DOWN_FAIL ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

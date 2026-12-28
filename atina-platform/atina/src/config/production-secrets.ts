/**
 * Production boot guard for secrets. Every value below is committed somewhere in this repo (code defaults,
 * config/env-aggregator.json, *.env.example, compose files, CI workflows, verify scripts), so anyone with
 * repo access knows it. production-secrets.test.ts fails if a new committed value is not listed here.
 */
export const PRODUCTION_SECRET_KEYS = [
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'DB_PASSWORD',
  'ADMIN_PASSWORD',
  'REDIS_PASSWORD',
] as const;

export type ProductionSecretKey = (typeof PRODUCTION_SECRET_KEYS)[number];

/** Compared case-insensitively against every key — a DB default reused as admin password is just as public. */
export const KNOWN_INSECURE_SECRET_VALUES: readonly string[] = [
  'Admin@123456',
  'change-me-strong-admin-password',
  'atina_password',
  'atina',
  'change-me-strong-db-password',
  'change-me-strong-redis-password',
  'ci-compose-placeholder',
  'ci_verify_only',
  'change-me-in-production',
  'change-me-in-development',
  'change-me-min-32-chars-random-production-jwt',
  'change-me-min-32-chars-for-development-only',
  'ci-jwt-secret-at-least-32-characters-long',
  'atina-docker-compose-dev-secret-min-32chars',
  'change-this-in-production',
  'refresh-change-me',
  'refresh-change-me-dev',
  'change-me-min-32-chars-random-production-refresh',
  'change-this-refresh-secret',
];

const PLACEHOLDER_PATTERN = /change[-_ ]?(me|this)|placeholder|replace[-_ ]?me|^<.*>$|for[-_ ]development[-_ ]only/i;

const MIN_LENGTH: Partial<Record<ProductionSecretKey, number>> = {
  JWT_SECRET: 32,
  JWT_REFRESH_SECRET: 32,
};

const INSECURE = new Set(KNOWN_INSECURE_SECRET_VALUES.map((v) => v.toLowerCase()));

export type ProductionSecretProblem = {
  key: ProductionSecretKey;
  reason: 'missing' | 'too_short' | 'repo_default';
};

export function isKnownInsecureSecret(value: string): boolean {
  const v = value.trim();
  return INSECURE.has(v.toLowerCase()) || PLACEHOLDER_PATTERN.test(v);
}

export function productionSecretProblems(env: NodeJS.ProcessEnv): ProductionSecretProblem[] {
  const problems: ProductionSecretProblem[] = [];
  for (const key of PRODUCTION_SECRET_KEYS) {
    const value = env[key]?.trim() ?? '';
    if (!value) {
      problems.push({ key, reason: 'missing' });
    } else if (isKnownInsecureSecret(value)) {
      problems.push({ key, reason: 'repo_default' });
    } else if (value.length < (MIN_LENGTH[key] ?? 0)) {
      problems.push({ key, reason: 'too_short' });
    }
  }
  return problems;
}

const REASON_TEXT: Record<ProductionSecretProblem['reason'], string> = {
  missing: 'not set',
  too_short: 'shorter than 32 characters',
  repo_default: 'uses a default/example value committed in the repository',
};

/** Never includes the secret values themselves. */
export function formatProductionSecretError(problems: ProductionSecretProblem[]): string {
  const lines = problems.map((p) => `  - ${p.key}: ${REASON_TEXT[p.reason]}`);
  return [
    'Refusing to start with NODE_ENV=production: insecure secrets.',
    ...lines,
    'Set a fresh random value for each (openssl rand -base64 48 | tr -d "\\n=/+") in atina-platform/atina/.env.docker.prod',
    '(DB_PASSWORD and REDIS_PASSWORD also in the root .env.docker.prod). See docs/DEPLOY-NEW-SERVER.md, section 6.',
  ].join('\n');
}

export function assertProductionSecrets(env: NodeJS.ProcessEnv): void {
  const problems = productionSecretProblems(env);
  if (problems.length) throw new Error(formatProductionSecretError(problems));
}

import fs from 'fs';
import path from 'path';
import {
  assertProductionSecrets,
  formatProductionSecretError,
  isKnownInsecureSecret,
  productionSecretProblems,
} from '../../config/production-secrets';

const REPO_ROOT = path.resolve(__dirname, '../../../../..');
const ATINA_ROOT = path.resolve(__dirname, '../../..');

/** Env names whose committed values could end up as JWT, DB, admin or Redis secrets in production. */
const SECRET_ENV_NAMES = [
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'DB_PASSWORD',
  'POSTGRES_PASSWORD',
  'ADMIN_PASSWORD',
  'REDIS_PASSWORD',
];
const NAME = `(?:${SECRET_ENV_NAMES.join('|')})`;

function readRepo(rel: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

function listRepoFiles(dir: string, match: (name: string) => boolean, depth = 3): string[] {
  const abs = path.join(REPO_ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth > 0 && !['node_modules', '.git', 'dist', '.next', 'internal'].includes(entry.name)) {
        out.push(...listRepoFiles(rel, match, depth - 1));
      }
    } else if (match(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

function cleanValue(raw: string): string {
  return raw.trim().replace(/^['"]|['"]$/g, '').trim();
}

function isReference(value: string): boolean {
  return !value || value.startsWith('$') || value.startsWith('<');
}

/** KEY=value (dotenv, shell), KEY: value (YAML), ${KEY:-value} (compose), optional('KEY', 'value') (config). */
function committedSecretValues(source: string): string[] {
  const patterns = [
    new RegExp(`(?:^|\\s|export\\s+)${NAME}=([^\\s#'"]+|'[^']*'|"[^"]*")`, 'gm'),
    new RegExp(`^\\s*-?\\s*${NAME}:\\s*([^\\s#]+)`, 'gm'),
    new RegExp(`\\$\\{${NAME}:?-([^}]*)\\}`, 'g'),
    new RegExp(`optional\\('${NAME}',\\s*'([^']*)'\\)`, 'g'),
  ];
  const values: string[] = [];
  for (const re of patterns) {
    for (const m of source.matchAll(re)) {
      const value = cleanValue(m[1] ?? '');
      if (!isReference(value)) values.push(value);
    }
  }
  return values;
}

function aggregatorValues(): string[] {
  const parsed = JSON.parse(readRepo('config/env-aggregator.json')) as Record<string, unknown>;
  const values: string[] = [];
  for (const block of Object.values(parsed)) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
      if (SECRET_ENV_NAMES.includes(key) && typeof value === 'string' && value.trim()) values.push(value.trim());
    }
  }
  return values;
}

const SECURE = {
  JWT_SECRET: 'Vq3pJm8tZr6yLw1sNc4hXb7kDf2gTa9e',
  JWT_REFRESH_SECRET: 'Hn5uRk2wPq8zMd4yBs7cLf1vGx6jTe3a',
  DB_PASSWORD: 'P9w2Lk7vQm4tZs8n',
  ADMIN_PASSWORD: 'Rt6!yNq3#bWx8Lmz',
  REDIS_PASSWORD: 'Gz7kVp2mXr9sQw4t',
};

describe('production secrets guard', () => {
  it('accepts strong random secrets', () => {
    expect(productionSecretProblems(SECURE)).toEqual([]);
    expect(() => assertProductionSecrets(SECURE)).not.toThrow();
  });

  it.each([
    ['ADMIN_PASSWORD', 'Admin@123456'],
    ['ADMIN_PASSWORD', 'change-me-strong-admin-password'],
    ['DB_PASSWORD', 'atina_password'],
    ['DB_PASSWORD', 'ci-compose-placeholder'],
    ['DB_PASSWORD', 'atina'],
    ['JWT_SECRET', 'ci-jwt-secret-at-least-32-characters-long'],
    ['JWT_SECRET', 'change-me-min-32-chars-random-production-jwt'],
    ['JWT_REFRESH_SECRET', 'change-me-min-32-chars-random-production-refresh'],
    ['REDIS_PASSWORD', 'change-me-strong-redis-password'],
    ['ADMIN_PASSWORD', 'atina_password'],
  ])('rejects %s = repo value %s', (key, value) => {
    expect(productionSecretProblems({ ...SECURE, [key]: value })).toEqual([{ key, reason: 'repo_default' }]);
  });

  it('rejects missing and short secrets', () => {
    expect(productionSecretProblems({ ...SECURE, ADMIN_PASSWORD: '  ', JWT_SECRET: 'short-but-random' })).toEqual([
      { key: 'JWT_SECRET', reason: 'too_short' },
      { key: 'ADMIN_PASSWORD', reason: 'missing' },
    ]);
  });

  it('error names every bad key, points to the deploy doc and never prints the values', () => {
    const env = { ...SECURE, ADMIN_PASSWORD: 'Admin@123456', DB_PASSWORD: 'atina_password' };
    let message = '';
    try {
      assertProductionSecrets(env);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('Refusing to start');
    expect(message).toContain('ADMIN_PASSWORD');
    expect(message).toContain('DB_PASSWORD');
    expect(message).toContain('docs/DEPLOY-NEW-SERVER.md');
    expect(message).not.toContain('Admin@123456');
    expect(message).not.toContain('atina_password');
    expect(formatProductionSecretError([{ key: 'JWT_SECRET', reason: 'too_short' }])).toContain('32 characters');
  });

  describe('stays in sync with values committed in the repository', () => {
    const sources: Array<[string, string[]]> = [
      ['config/env-aggregator.json', aggregatorValues()],
      ['atina src/config/index.ts', committedSecretValues(fs.readFileSync(path.join(ATINA_ROOT, 'src/config/index.ts'), 'utf8'))],
      ...[
        ...listRepoFiles('.', (n) => /^\.env.*example$/.test(n)),
        ...listRepoFiles('.', (n) => /^docker-compose.*\.ya?ml$/.test(n)),
        ...listRepoFiles('.github/workflows', (n) => /\.ya?ml$/.test(n)),
        'scripts/verify-monorepo-vps.sh',
      ].map((rel): [string, string[]] => [rel, committedSecretValues(readRepo(rel))]),
    ];

    it('scans the env examples, compose files and CI workflows', () => {
      const scanned = sources.map(([rel]) => rel);
      expect(scanned).toEqual(
        expect.arrayContaining([
          '.env.docker.prod.example',
          path.join('atina-platform', 'atina', '.env.example'),
          'docker-compose.prod.yml',
          path.join('.github', 'workflows', 'ci-monorepo.yml'),
        ]),
      );
      expect(sources.flatMap(([, values]) => values).length).toBeGreaterThan(10);
    });

    it.each(sources)('%s', (_rel, values) => {
      const unknown = values.filter((v) => !isKnownInsecureSecret(v));
      expect(unknown).toEqual([]);
    });
  });
});

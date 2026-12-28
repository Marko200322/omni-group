import fs from 'fs';
import path from 'path';

describe('docker-compose.prod.yml redis', () => {
  const compose = fs.readFileSync(path.resolve(__dirname, '../../../../../docker-compose.prod.yml'), 'utf8');
  const redisBlock = compose.slice(compose.indexOf('\n  redis:'), compose.indexOf('\n  migrate:'));

  it('never evicts keys, because Bull jobs and job locks live in this Redis', () => {
    expect(redisBlock).toMatch(/--maxmemory-policy noeviction/);
    expect(redisBlock).not.toMatch(/allkeys-|volatile-/);
  });

  it('requires a password and passes it to atina-api', () => {
    expect(redisBlock).toMatch(/--requirepass \$\{REDIS_PASSWORD\}/);
    expect(compose).toMatch(/REDIS_PASSWORD: \$\{REDIS_PASSWORD\}/);
  });

  it('binds app ports to localhost by default', () => {
    expect(compose).toMatch(/ATINA_PORT:-127\.0\.0\.1:3000/);
    expect(compose).toMatch(/WEB_PORT:-127\.0\.0\.1:3010/);
  });
});

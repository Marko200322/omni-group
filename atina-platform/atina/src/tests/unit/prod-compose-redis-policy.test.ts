import fs from 'fs';
import path from 'path';

describe('docker-compose.prod.yml redis', () => {
  const compose = fs.readFileSync(path.resolve(__dirname, '../../../../../docker-compose.prod.yml'), 'utf8');
  const redisBlock = compose.slice(compose.indexOf('\n  redis:'), compose.indexOf('\n  migrate:'));

  it('never evicts keys, because Bull jobs and job locks live in this Redis', () => {
    expect(redisBlock).toMatch(/--maxmemory-policy noeviction/);
    expect(redisBlock).not.toMatch(/allkeys-|volatile-/);
  });
});

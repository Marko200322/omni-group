import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '../..');

function listTs(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'tests' ? [] : listTs(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

describe('ecosystem_systems.revenue_generated', () => {
  it('is never incremented by module code (estimates go to estimated_revenue)', () => {
    const offenders = listTs(SRC).filter((file) =>
      /revenue_generated\s*=\s*revenue_generated\s*\+/.test(fs.readFileSync(file, 'utf8'))
    );
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
  });
});

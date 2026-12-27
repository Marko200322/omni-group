import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DOWN_MIGRATIONS_DIR,
  DOWN_SUFFIX,
  FIRST_REVERSIBLE_MIGRATION,
  listDownVersions,
  listUpVersions,
  planRollback,
  rollbackMigrations,
  Queryable,
} from '../../database/migration-rollback';

function fakeClient(applied: string[], failOn?: string) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const client: Queryable = {
    query: jest.fn(async (text: string, params?: unknown[]) => {
      calls.push({ text, params });
      if (text.startsWith('SELECT version FROM schema_migrations')) {
        return { rows: applied.map((version) => ({ version })) };
      }
      if (failOn && text.includes(failOn)) throw new Error('boom');
      return { rows: [] };
    }),
  };
  return { client, calls };
}

describe('migration rollback', () => {
  describe('down scripts', () => {
    it(`every migration from ${FIRST_REVERSIBLE_MIGRATION} on has a down script`, () => {
      const down = listDownVersions();
      const missing = listUpVersions().filter((v) => v >= FIRST_REVERSIBLE_MIGRATION && !down.has(v));
      expect(missing).toEqual([]);
    });

    it('down scripts leave the transaction to the runner', () => {
      for (const file of fs.readdirSync(DOWN_MIGRATIONS_DIR).filter((f) => f.endsWith(DOWN_SUFFIX))) {
        const sql = fs.readFileSync(path.join(DOWN_MIGRATIONS_DIR, file), 'utf-8');
        expect(`${file}: ${/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im.test(sql)}`).toBe(`${file}: false`);
      }
    });

    it('the forward runner does not pick up down scripts', () => {
      expect(listUpVersions().some((v) => v.endsWith('.down'))).toBe(false);
    });
  });

  describe('planRollback', () => {
    const applied = ['059_order_documents', '060_a', '061_b', '062_c'];
    const down = new Set(['060_a', '061_b', '062_c']);

    it('rolls back everything newer than the target, newest first', () => {
      expect(planRollback(applied, down, { to: '059_order_documents' })).toEqual({
        versions: ['062_c', '061_b', '060_a'],
        missingDown: [],
      });
    });

    it('rolls back a number of steps', () => {
      expect(planRollback(applied, down, { steps: 2 }).versions).toEqual(['062_c', '061_b']);
    });

    it('reports migrations without a down script', () => {
      expect(planRollback(applied, down, { steps: 4 }).missingDown).toEqual(['059_order_documents']);
    });

    it('rejects a target that was never applied and non-positive steps', () => {
      expect(() => planRollback(applied, down, { to: '058_x' })).toThrow('not an applied migration');
      expect(() => planRollback(applied, down, { steps: 0 })).toThrow('positive integer');
    });
  });

  describe('rollbackMigrations', () => {
    let downDir: string;

    beforeEach(() => {
      downDir = fs.mkdtempSync(path.join(os.tmpdir(), 'down-'));
      fs.writeFileSync(path.join(downDir, `060_a${DOWN_SUFFIX}`), 'DROP TABLE a;');
      fs.writeFileSync(path.join(downDir, `061_b${DOWN_SUFFIX}`), 'DROP TABLE b;');
    });

    afterEach(() => fs.rmSync(downDir, { recursive: true, force: true }));

    it('runs each down script in its own transaction and removes its schema_migrations row', async () => {
      const { client, calls } = fakeClient(['059_x', '060_a', '061_b']);
      const result = await rollbackMigrations(client, { target: { to: '059_x' }, downDir });
      expect(result.rolledBack).toEqual(['061_b', '060_a']);
      expect(calls.slice(1).map((c) => c.text)).toEqual([
        'BEGIN',
        'DROP TABLE b;',
        'DELETE FROM schema_migrations WHERE version = $1',
        'COMMIT',
        'BEGIN',
        'DROP TABLE a;',
        'DELETE FROM schema_migrations WHERE version = $1',
        'COMMIT',
      ]);
      expect(calls[3].params).toEqual(['061_b']);
    });

    it('undoes a failing down script and stops', async () => {
      const { client, calls } = fakeClient(['059_x', '060_a', '061_b'], 'DROP TABLE b');
      await expect(rollbackMigrations(client, { target: { to: '059_x' }, downDir })).rejects.toThrow(
        'Rollback of 061_b failed and was undone'
      );
      expect(calls.map((c) => c.text)).toContain('ROLLBACK');
      expect(calls.map((c) => c.text)).not.toContain('DROP TABLE a;');
    });

    it('refuses before changing anything when a down script is missing', async () => {
      const { client, calls } = fakeClient(['058_y', '059_x', '060_a']);
      await expect(rollbackMigrations(client, { target: { to: '058_y' }, downDir })).rejects.toThrow(
        /No down script for 059_x.*restore/
      );
      expect(calls).toHaveLength(1);
    });

    it('dry run only reports the plan', async () => {
      const { client, calls } = fakeClient(['059_x', '060_a', '061_b']);
      const result = await rollbackMigrations(client, { target: { steps: 1 }, downDir, dryRun: true });
      expect(result).toEqual({ rolledBack: [], plan: { versions: ['061_b'], missingDown: [] } });
      expect(calls).toHaveLength(1);
    });
  });
});

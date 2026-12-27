import fs from 'fs';
import path from 'path';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../database/migrations');

/**
 * 012 and 013 were each used twice before this guard existed. migrate.ts records the full filename stem in
 * schema_migrations, so renaming them would re-apply them on every existing database. They stay as they are;
 * see MIGRATION_NOTES.md. Any other shared prefix fails.
 */
const GRANDFATHERED_DUPLICATES: Record<string, string[]> = {
  '012': ['012_ai_rag_chunks.sql', '012_video_meetings.sql'],
  '013': ['013_avatar_conversations.sql', '013_payments_kriptoman_provider.sql'],
};

describe('SQL migration numbering', () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();

  it('names every migration NNN_snake_case.sql', () => {
    expect(files.filter((f) => !/^\d{3}_[a-z0-9_]+\.sql$/.test(f))).toEqual([]);
  });

  it('allows no new duplicate numeric prefixes', () => {
    const byPrefix = new Map<string, string[]>();
    for (const file of files) {
      const prefix = file.slice(0, 3);
      byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), file]);
    }
    const duplicates = Object.fromEntries([...byPrefix].filter(([, list]) => list.length > 1));
    expect(duplicates).toEqual(GRANDFATHERED_DUPLICATES);
  });
});

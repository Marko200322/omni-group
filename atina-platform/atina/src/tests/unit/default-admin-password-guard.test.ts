import bcrypt from 'bcryptjs';
import * as db from '../../database/connection';
import {
  assertNoDefaultAdminPassword,
  findAdminsWithDefaultPassword,
} from '../../database/default-admin-password-guard';

jest.mock('../../database/connection');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

function admins(rows: Array<{ email: string; password_hash: string | null }>) {
  mockQuery.mockResolvedValue({ rows, rowCount: rows.length } as never);
}

describe('default admin password guard', () => {
  let defaultHash: string;
  let strongHash: string;

  beforeAll(async () => {
    defaultHash = await bcrypt.hash('Admin@123456', 4);
    strongHash = await bcrypt.hash('Rt6!yNq3#bWx8Lmz', 4);
  });

  beforeEach(() => mockQuery.mockReset());

  it('finds admins whose stored hash is a repository default password', async () => {
    admins([
      { email: 'admin@atina.io', password_hash: defaultHash },
      { email: 'owner@omnigrouptech.com', password_hash: strongHash },
      { email: 'broken@omnigrouptech.com', password_hash: 'not-a-bcrypt-hash' },
    ]);
    await expect(findAdminsWithDefaultPassword()).resolves.toEqual(['admin@atina.io']);
  });

  it('refuses to start and explains how to reset the admin password', async () => {
    admins([{ email: 'admin@atina.io', password_hash: defaultHash }]);
    const message = await assertNoDefaultAdminPassword().then(
      () => '',
      (err: Error) => err.message,
    );
    expect(message).toMatch(/Refusing to start[\s\S]*admin@atina\.io[\s\S]*run --rm seed/);
    expect(message).not.toContain('Admin@123456');
  });

  it('starts when every admin has a non-default password', async () => {
    admins([{ email: 'owner@omnigrouptech.com', password_hash: strongHash }]);
    await expect(assertNoDefaultAdminPassword()).resolves.toBeUndefined();
  });

  it('only warns when the users table cannot be read', async () => {
    mockQuery.mockRejectedValue(new Error('relation "users" does not exist'));
    await expect(assertNoDefaultAdminPassword()).resolves.toBeUndefined();
  });
});

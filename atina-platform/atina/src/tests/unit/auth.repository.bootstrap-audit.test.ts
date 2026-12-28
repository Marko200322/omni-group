import { AuthRepository } from '../../modules/auth/repository/auth.repository';
import * as db from '../../database/connection';

jest.mock('../../database/connection');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

describe('AuthRepository.insertBootstrapAudit', () => {
  it('casts the reused user id param per column (uuid actor, varchar entity_id)', async () => {
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as never);
    await new AuthRepository().insertBootstrapAudit('2a9e86cb-02b5-4c3c-8438-d2a946263ff6', 'auth_register_bootstrap', '{}');

    const [sql, params] = mockQuery.mock.calls[0];
    // Without explicit casts Postgres rejects $1 as "inconsistent types deduced" (uuid vs varchar).
    expect(sql).toContain('$1::uuid');
    expect(sql).toContain('$1::text');
    expect(params).toEqual(['2a9e86cb-02b5-4c3c-8438-d2a946263ff6', 'auth_register_bootstrap', '{}']);
  });
});

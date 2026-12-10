const mockQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
jest.mock('../../database/connection', () => ({ query: (...args: unknown[]) => mockQuery(...args) }));

import { OutreachSuppressionRepository } from '../../modules/autonomy-loop/repository/outreach-suppression.repository';

describe('OutreachSuppressionRepository', () => {
  beforeEach(() => mockQuery.mockClear());

  it('matches the normalized address and domain blocks on the domain or a parent domain', async () => {
    await new OutreachSuppressionRepository().findMatch('  Kontakt@Mail.Rheinwerk.example ');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual(['kontakt@mail.rheinwerk.example', 'mail.rheinwerk.example']);
    expect(sql).toContain('LOWER(email) = $1');
    expect(sql).toContain("RIGHT($2, LENGTH(domain) + 1) = '.' || LOWER(domain)");
  });

  it('stores addresses lowercased with their domain and ignores duplicates', async () => {
    await new OutreachSuppressionRepository().addEmail('Info@Mueller.example', 'unsubscribe', 'unsubscribe_link');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(params.slice(0, 3)).toEqual(['info@mueller.example', 'mueller.example', 'unsubscribe']);
    expect(sql).toContain('ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL DO NOTHING');
  });
});

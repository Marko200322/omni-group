const mockInsert = jest.fn().mockResolvedValue({ rows: [{ id: 'hot-1' }] });
jest.mock('../../modules/client-hunter/repository/hot-clients.repository', () => ({
  HotClientsRepository: jest.fn().mockImplementation(() => ({ insert: mockInsert })),
}));

import { HotClientsService } from '../../modules/client-hunter/service/hot-clients.service';

describe('HotClientsService.recordFromHunt platform guard', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['XING Jobs', 'xing_jobs'],
    ['StepStone Germany', 'stepstone_de'],
    ['Indeed Deutschland GmbH', 'indeed_de'],
  ])('refuses to store the job board %s as the client company', async (companyName, platformSlug) => {
    const row = await new HotClientsService().recordFromHunt({ userId: 'u1', platformSlug, companyName });
    expect(row).toBeNull();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('refuses rows without a hiring company', async () => {
    expect(await new HotClientsService().recordFromHunt({ userId: 'u1', platformSlug: 'stepstone_de' })).toBeNull();
    expect(await new HotClientsService().recordFromHunt({ userId: 'u1', platformSlug: 'unknown_board' })).toBeNull();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('stores the hiring company found on the board', async () => {
    const row = await new HotClientsService().recordFromHunt({
      userId: 'u1',
      platformSlug: 'stepstone_de',
      companyName: 'Müller Logistik GmbH',
      metadata: { source_url: 'https://www.stepstone.de/stellenangebote--1.html' },
    });
    expect(row).toEqual({ id: 'hot-1' });
    expect(mockInsert.mock.calls[0][0]).toMatchObject({
      companyName: 'Müller Logistik GmbH',
      platformName: 'StepStone Germany',
      metadata: expect.objectContaining({ source_url: 'https://www.stepstone.de/stellenangebote--1.html' }),
    });
  });
});

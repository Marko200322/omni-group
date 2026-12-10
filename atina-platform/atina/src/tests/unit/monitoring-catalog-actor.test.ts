/**
 * Fresh-DB regressions: catalog seeds must satisfy the 045 layer CHECK, and the
 * scheduler must not write a fake user id into FK columns (users(id)).
 */
import fs from 'fs';
import path from 'path';

const ensureService = jest.fn().mockResolvedValue({ rows: [], rowCount: 1 });

jest.mock('../../modules/monitoring/repository/monitoring.repository', () => ({
  MonitoringRepository: jest.fn().mockImplementation(() => ({ ensureService })),
}));

const runEngine = jest.fn().mockResolvedValue({ overall: { state: 'HEALTHY' } });

function allowedLayersFrom045(): string[] {
  const sql = fs.readFileSync(
    path.join(__dirname, '../../database/migrations/045_monitoring_engine.sql'),
    'utf8',
  );
  const m = sql.match(/CHECK \(layer IN \(([^)]*)\)\)/);
  if (!m) throw new Error('layer CHECK not found in 045');
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

describe('monitoring fresh-DB constraints', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ensureCatalogServices only uses layers allowed by monitoring_services_layer_check', async () => {
    const { MonitoringService } = await import('../../modules/monitoring/service/monitoring.service');
    await new MonitoringService().ensureCatalogServices();

    const allowed = allowedLayersFrom045();
    expect(ensureService).toHaveBeenCalled();
    for (const [input] of ensureService.mock.calls) {
      expect(allowed).toContain(input.layer);
    }
  });

  it('scheduler tick runs the engine with a null actor user id', async () => {
    jest.resetModules();
    jest.doMock('../../modules/monitoring/service/monitoring.service', () => ({
      MonitoringService: jest.fn().mockImplementation(() => ({ runEngine })),
    }));
    const { config } = await import('../../config');
    const mon = (config as unknown as { monitoring: { enabled: boolean; schedulerEnabled: boolean } }).monitoring;
    const prev = { ...mon };
    mon.enabled = true;
    mon.schedulerEnabled = true;
    try {
      const { MonitoringSchedulerService } = await import(
        '../../modules/monitoring/service/monitoring-scheduler.service'
      );
      await new MonitoringSchedulerService().tick();
    } finally {
      mon.enabled = prev.enabled;
      mon.schedulerEnabled = prev.schedulerEnabled;
    }

    expect(runEngine).toHaveBeenCalledTimes(1);
    expect(runEngine.mock.calls[0][0]).toEqual(expect.objectContaining({ userId: null }));
  });
});

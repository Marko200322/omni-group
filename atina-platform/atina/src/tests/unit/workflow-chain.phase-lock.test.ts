import { AppError } from '../../utils/errors';
import { WorkflowChainService } from '../../modules/workflow-chain/service/workflow-chain.service';
import { workflowModuleMinPhases } from '../../modules/workflow-chain/workflow-chain-phase';
import * as db from '../../database/connection';

// eslint-disable-next-line no-var
var workflowRepo: { get: jest.Mock; touchRun: jest.Mock };

jest.mock('../../modules/workflow-chain/repository/workflow-chain.repository', () => {
  workflowRepo = {
    get: jest.fn(),
    touchRun: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }),
  };
  return { WorkflowChainRepository: jest.fn().mockImplementation(() => workflowRepo) };
});

const executeMock = jest.fn();
jest.mock('../../modules/shared/ecosystem-run.executor', () => ({
  getEcosystemRunExecutor: () => ({ execute: (...a: unknown[]) => executeMock(...a) }),
}));

jest.mock('../../database/connection');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

function chainWith(steps: Array<Record<string, unknown>>) {
  workflowRepo.get.mockResolvedValue({
    rows: [{ id: 'wf-1', name: 'Phase test', status: 'active', chain_definition: steps }],
    rowCount: 1,
  });
}

function dbPhase(phase: string) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('phase-launch-control')) {
      return { rows: [{ config: { current_phase: phase } }], rowCount: 1 } as never;
    }
    if (sql.includes('RETURNING id')) return { rows: [{ id: 'exec-1' }], rowCount: 1 } as never;
    return { rows: [], rowCount: 1 } as never;
  });
}

describe('workflow chain phase lock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('never lets a chain step run below the module HTTP phase', () => {
    const phases = workflowModuleMinPhases();
    expect(phases.forge).toBe('v3');
    expect(phases['apex-predator']).toBe('v3');
    expect(phases['titan-master']).toBe('v3');
    expect(phases.craftor).toBe('v3');
    expect(phases['integration-hub']).toBe('v3');
    expect(phases['ai-memory']).toBe('v6');
    expect(phases.payments).toBe('v2');
  });

  it.each([
    ['forge', 'execute'],
    ['apex-predator', 'run'],
  ])('force=true cannot run a %s step at launch phase v2', async (moduleSlug, action) => {
    chainWith([{ step: `Run ${moduleSlug}`, moduleSlug, action, config: {} }]);
    dbPhase('v2');
    const service = new WorkflowChainService();

    const run = service.run('user-1', 'wf-1', {}, true);

    await expect(run).rejects.toBeInstanceOf(AppError);
    await expect(run).rejects.toMatchObject({ statusCode: 403, code: 'PHASE_LOCKED' });
    expect(executeMock).not.toHaveBeenCalled();
    const forceAudit = mockQuery.mock.calls.find(([sql]) => String(sql).includes("'workflow_force_run'"));
    expect(forceAudit).toBeUndefined();
  });

  it('runs v3 steps once the platform phase is v3', async () => {
    chainWith([{ step: 'Run Forge', moduleSlug: 'forge', action: 'execute', config: {} }]);
    dbPhase('v3');
    const service = new WorkflowChainService();

    const result = await service.validate('user-1', 'wf-1');

    expect(result.currentPhase).toBe('v3');
    expect(result.phaseLocked).toEqual([]);
  });

  it('does not allow workflow chains to change the platform phase', async () => {
    chainWith([{ step: 'Escalate', moduleSlug: 'phase-launch', action: 'set', config: { phase: 'v6' } }]);
    dbPhase('v2');
    const service = new WorkflowChainService();

    const result = await service.validate('user-1', 'wf-1');

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      expect.objectContaining({ reason: "Unsupported action 'set' for 'phase-launch'" }),
    ]);

    await service.run('user-1', 'wf-1', {}, true);
    const phaseWrite = mockQuery.mock.calls.find(
      ([sql]) => /UPDATE modules|INSERT INTO modules/i.test(String(sql)) && String(sql).includes('phase')
    );
    expect(phaseWrite).toBeUndefined();
  });
});

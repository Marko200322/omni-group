import { config } from '../../config';
import { industryCategoryToClosedLoopSlug } from '../../shared/industry/industry-catalog';
import { AutonomyOrchestratorService } from '../../modules/autonomy-loop/service/autonomy-orchestrator.service';
import { AutonomyBudgetService } from '../../modules/autonomy-loop/service/autonomy-budget.service';

describe('closed-loop vertical growth', () => {
  const saved = config.autonomy.closedLoopVerticalGrowthEnabled;

  afterEach(() => {
    config.autonomy.closedLoopVerticalGrowthEnabled = saved;
    jest.restoreAllMocks();
  });

  it('maps industry categories to catalog slugs', () => {
    expect(industryCategoryToClosedLoopSlug('healthcare-dental')).toMatch(/healthcare|dental/);
    expect(industryCategoryToClosedLoopSlug('professional_services')).toMatch(/professional/);
  });

  it('skips runClosedLoopForVertical when the flag is off', async () => {
    config.autonomy.closedLoopVerticalGrowthEnabled = false;
    const orch = new AutonomyOrchestratorService();
    const out = await orch.runClosedLoopForVertical('u1', 'healthcare-dental', { runDeploy: false });
    expect(out.steps[0]).toMatchObject({
      step: 'closed_loop_vertical_growth',
      status: 'skipped',
    });
  });

  it('skips when the monthly AI cap is already reached', async () => {
    config.autonomy.closedLoopVerticalGrowthEnabled = true;
    config.autonomy.closedLoopMonthlyAiCapUsd = 10;
    jest.spyOn(AutonomyBudgetService.prototype, 'getClosedLoopVerticalSpendThisMonthUsd').mockResolvedValue(10);
    const orch = new AutonomyOrchestratorService();
    const out = await orch.runClosedLoopForVertical('u1', 'healthcare-dental', { runDeploy: false });
    expect(out.steps[0].detail).toMatchObject({ reason: 'monthly_ai_cap' });
  });
});
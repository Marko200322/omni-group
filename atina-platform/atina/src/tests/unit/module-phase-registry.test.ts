import { LAUNCH_PHASE, MODULE_PHASE_REGISTRY } from '../../core/module-phase-registry';
import { comparePhase } from '../../core/phase-env';
import { getModulePhaseRequirements } from '../../modules/phase-launch/middleware/phase-activation.middleware';

/** Moduli u koje lansirani proizvod (sajt, checkout, isporuka, portal, admin, Omi, avatari) šalje upise. */
const LAUNCH_WRITE_MODULES = [
  'auth',
  'users',
  'admin',
  'public-site',
  'billing',
  'payments',
  'subscriptions',
  'support',
  'tasks',
  'documents',
  'notifications',
  'crm',
  'client-hunter',
  'problem-hunter',
  'outreach',
  'deal-offer',
  'marketing',
  'marketing-growth',
  'monitoring',
  'alert-system',
  'analytics',
  'cursor-agent',
  'workflow-chain',
  'autonomy-loop',
  'resource-procurement',
  'product-factory',
  'reinvestment',
  'ai-memory',
  'ai-rag',
  'video-meetings',
  'live-call-avatar',
  'phase-launch',
];

const LOCKED_AT_LAUNCH = [
  'titan-score',
  'titan-master',
  'titanis',
  'titanix',
  'dominus360',
  'craftor',
  'omnitube',
  'omnigame',
  'atina-system',
  'sistem-naplate',
  'forge',
  'scaling',
];

const PHANTOM_SLUGS = [
  'edge-swarm',
  'pdf-legal-alignment',
  'dominus-swarm-batch-125k',
  'vision-full',
  'apex-predator',
  'proxy-rotation',
  'template-engine',
  'digital-signature',
  'package-pricing',
];

describe('MODULE_PHASE_REGISTRY', () => {
  it('launches at v2, matching docker-compose.prod.yml', () => {
    expect(LAUNCH_PHASE).toBe('v2');
  });

  it.each(LAUNCH_WRITE_MODULES)('%s accepts writes at the launch phase', (slug) => {
    const required = getModulePhaseRequirements()[slug];
    expect(required).toBeDefined();
    expect(comparePhase(LAUNCH_PHASE, required)).toBeGreaterThanOrEqual(0);
  });

  it.each(LOCKED_AT_LAUNCH)('%s stays write-locked at the launch phase', (slug) => {
    const required = getModulePhaseRequirements()[slug];
    expect(required).toBeDefined();
    expect(comparePhase(LAUNCH_PHASE, required)).toBeLessThan(0);
  });

  it('has no phantom slugs without a mounted module', () => {
    const reqs = getModulePhaseRequirements();
    for (const slug of PHANTOM_SLUGS) {
      expect(MODULE_PHASE_REGISTRY[slug]).toBeUndefined();
      expect(reqs[slug]).toBeUndefined();
    }
  });

  it('getModulePhaseRequirements exposes registry slugs', () => {
    const reqs = getModulePhaseRequirements();
    expect(reqs['alert-system']).toBe('v1');
    expect(reqs.scaling).toBe('v5');
    expect(reqs['live-call-avatar']).toBe('v2');
    expect(Object.keys(reqs).length).toBeGreaterThan(40);
  });
});

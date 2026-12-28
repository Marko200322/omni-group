import { maxPhase, type Phase } from '../../core/phase-env';
import { getModulePhaseRequirements } from '../phase-launch/middleware/phase-activation.middleware';

/**
 * Chain steps call services in-process and skip the HTTP phase guard, so a step may never run below the
 * module's HTTP phase. These modules are additionally held higher inside chains.
 */
export const WORKFLOW_STRICTER_PHASES: Readonly<Record<string, Phase>> = {
  /** Ecosystem step only; the HTTP module is no longer mounted. */
  'template-engine': 'v2',
  'integration-hub': 'v3',
  'api-gateway': 'v4',
  'self-healing': 'v4',
  'backup-recovery': 'v4',
  'load-balancer': 'v5',
  'system-updater': 'v5',
  'ai-memory': 'v6',
  recommendation: 'v6',
};

export function workflowModuleMinPhases(): Record<string, Phase> {
  const merged: Record<string, Phase> = { ...getModulePhaseRequirements() };
  for (const [slug, phase] of Object.entries(WORKFLOW_STRICTER_PHASES)) {
    merged[slug] = merged[slug] ? maxPhase(merged[slug], phase) : phase;
  }
  return merged;
}

export const PHASE_LOCKED_CODE = 'PHASE_LOCKED';

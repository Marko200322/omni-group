import { comparePhase, PHASE_ORDER, type Phase } from './phase-env';
import { MODULE_PHASE_REGISTRY } from './module-phase-registry';

/** Šta se pali na svakoj fazi — izvedeno iz MODULE_PHASE_REGISTRY, da boot log i phase guard ne mogu da se raziđu. */
export type PhaseBootStep = {
  phase: Phase;
  label: string;
  /** Slug-ovi modula čija je minimalna faza tačno ova (log + admin boot-status). */
  activates: readonly string[];
  /** Za v6: obavezan PDF legal sign-off pre boot-a. */
  requiresPdfLegalSignoff?: boolean;
};

const PHASE_LABELS: Record<Phase, string> = {
  v1: 'Core SaaS',
  v2: 'Launch: sales, checkout, fulfillment, portal, AI support',
  v3: 'Blueprint modules (locked at launch)',
  v4: 'Reserved',
  v5: 'Horizontal scaling',
  v6: 'PDF legal sign-off gate',
};

function modulesAtPhase(phase: Phase): string[] {
  return Object.entries(MODULE_PHASE_REGISTRY)
    .filter(([, required]) => required === phase)
    .map(([slug]) => slug)
    .sort();
}

export const PHASE_BOOT_MANIFEST: readonly PhaseBootStep[] = PHASE_ORDER.map((phase) => ({
  phase,
  label: PHASE_LABELS[phase],
  activates: modulesAtPhase(phase),
  ...(phase === 'v6' ? { requiresPdfLegalSignoff: true } : {}),
}));

export const EDGE_SWARM_MAX_PROFILES_V6 = 125_000;
export const EDGE_SWARM_MAX_PROFILES_PRE_V6 = 10_000;

export function manifestStepsUpTo(target: Phase): PhaseBootStep[] {
  return PHASE_BOOT_MANIFEST.filter((step) => comparePhase(target, step.phase) >= 0);
}

export function edgeSwarmProfileCap(phase: Phase): number {
  return comparePhase(phase, 'v6') >= 0 ? EDGE_SWARM_MAX_PROFILES_V6 : EDGE_SWARM_MAX_PROFILES_PRE_V6;
}

export function phaseRequiresPdfSignoff(phase: Phase): boolean {
  return comparePhase(phase, 'v6') >= 0;
}

export function orderedPhasesThrough(target: Phase): Phase[] {
  const idx = PHASE_ORDER.indexOf(target);
  return idx >= 0 ? [...PHASE_ORDER.slice(0, idx + 1)] : ['v1'];
}

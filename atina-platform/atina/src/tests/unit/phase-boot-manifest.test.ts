import {
  EDGE_SWARM_MAX_PROFILES_PRE_V6,
  EDGE_SWARM_MAX_PROFILES_V6,
  edgeSwarmProfileCap,
  manifestStepsUpTo,
  orderedPhasesThrough,
  phaseRequiresPdfSignoff,
  PHASE_BOOT_MANIFEST,
} from '../../core/phase-boot-manifest';
import { MODULE_PHASE_REGISTRY } from '../../core/module-phase-registry';

describe('phase-boot-manifest', () => {
  it('defines six boot steps ending at v6', () => {
    expect(PHASE_BOOT_MANIFEST).toHaveLength(6);
    expect(PHASE_BOOT_MANIFEST.at(-1)?.phase).toBe('v6');
    expect(PHASE_BOOT_MANIFEST.at(-1)?.requiresPdfLegalSignoff).toBe(true);
  });

  it('activates exactly the registry modules at their phase', () => {
    const fromManifest = PHASE_BOOT_MANIFEST.flatMap((step) => step.activates.map((slug) => [slug, step.phase]));
    expect(Object.fromEntries(fromManifest)).toEqual(MODULE_PHASE_REGISTRY);
    expect(fromManifest).toHaveLength(Object.keys(MODULE_PHASE_REGISTRY).length);
  });

  it('lists no phantom slugs', () => {
    const all = PHASE_BOOT_MANIFEST.flatMap((step) => step.activates);
    for (const phantom of ['edge-swarm', 'pdf-legal-alignment', 'dominus-swarm-batch-125k', 'vision-full']) {
      expect(all).not.toContain(phantom);
    }
  });

  it('v2 launch step activates checkout, fulfillment and AI support', () => {
    const v2 = PHASE_BOOT_MANIFEST.find((step) => step.phase === 'v2');
    expect(v2?.activates).toEqual(expect.arrayContaining(['billing', 'payments', 'video-meetings', 'live-call-avatar', 'ai-rag']));
  });

  it('manifestStepsUpTo v3 includes v1-v3 only', () => {
    const steps = manifestStepsUpTo('v3');
    expect(steps.map((s) => s.phase)).toEqual(['v1', 'v2', 'v3']);
  });

  it('edgeSwarmProfileCap respects v6 threshold', () => {
    expect(edgeSwarmProfileCap('v5')).toBe(EDGE_SWARM_MAX_PROFILES_PRE_V6);
    expect(edgeSwarmProfileCap('v6')).toBe(EDGE_SWARM_MAX_PROFILES_V6);
  });

  it('phaseRequiresPdfSignoff only from v6', () => {
    expect(phaseRequiresPdfSignoff('v5')).toBe(false);
    expect(phaseRequiresPdfSignoff('v6')).toBe(true);
  });

  it('orderedPhasesThrough returns prefix of phase order', () => {
    expect(orderedPhasesThrough('v4')).toEqual(['v1', 'v2', 'v3', 'v4']);
    expect(orderedPhasesThrough('invalid' as 'v1')).toEqual(['v1']);
  });
});

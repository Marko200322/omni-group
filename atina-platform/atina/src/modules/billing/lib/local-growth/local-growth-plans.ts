import { resolveBaseDeliverableId } from '../industry-package-id';

export type LocalGrowthPlanId = 'local-growth' | 'local-growth-plus';

export type LocalGrowthPlan = {
  id: LocalGrowthPlanId;
  name: string;
  /** Local search phrases whose Google Maps position is measured each month. */
  searchPhrases: number;
  postsPerMonth: number;
  /** Competing places benchmarked from the main phrase (0 = no benchmark). */
  competitors: number;
  servicePageDrafts: number;
  responseHours: number;
};

export const LOCAL_GROWTH_PLANS: Record<LocalGrowthPlanId, LocalGrowthPlan> = {
  'local-growth': {
    id: 'local-growth',
    name: 'Local Growth',
    searchPhrases: 3,
    postsPerMonth: 4,
    competitors: 0,
    servicePageDrafts: 0,
    responseHours: 48,
  },
  'local-growth-plus': {
    id: 'local-growth-plus',
    name: 'Local Growth Plus',
    searchPhrases: 5,
    postsPerMonth: 8,
    competitors: 3,
    servicePageDrafts: 2,
    responseHours: 24,
  },
};

export const LOCAL_GROWTH_BASE_IDS: readonly LocalGrowthPlanId[] = ['local-growth', 'local-growth-plus'];

/** Max phrases accepted at checkout (the largest plan); smaller plans measure the first N. */
export const LOCAL_GROWTH_MAX_PHRASES = 5;

export function isLocalGrowthDeliverable(deliverableId: string): boolean {
  return (LOCAL_GROWTH_BASE_IDS as readonly string[]).includes(resolveBaseDeliverableId(deliverableId.trim()));
}

export function localGrowthPlanFor(deliverableId: string): LocalGrowthPlan | null {
  const base = resolveBaseDeliverableId(deliverableId.trim());
  return (LOCAL_GROWTH_PLANS as Record<string, LocalGrowthPlan>)[base] ?? null;
}

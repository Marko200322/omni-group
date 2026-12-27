import type { Phase } from './phase-env';

/**
 * Faza pri kojoj produkcija radi na lansiranju (docker-compose.prod.yml: PHASE=v2).
 * Svaki modul koji lansirani proizvod koristi za upise mora biti na ovoj fazi ili nižoj.
 */
export const LAUNCH_PHASE: Phase = 'v2';

/** Minimalna faza po modulu — pokriva sve slug-ove registrovane u CoreEngine. */
export const MODULE_PHASE_REGISTRY: Record<string, Phase> = {
  auth: 'v1',
  users: 'v1',
  tasks: 'v1',
  documents: 'v1',
  support: 'v1',
  subscriptions: 'v1',
  crm: 'v1',
  'template-engine': 'v2',
  validator: 'v2',
  'deal-offer': 'v2',
  'follow-up': 'v2',
  'follow-up-automation': 'v2',
  'client-hunter': 'v2',
  'problem-hunter': 'v2',
  'lead-scoring': 'v2',
  outreach: 'v2',
  'marketing-growth': 'v2',
  /** Observe/recommend only — no ad spend authority */
  marketing: 'v1',
  'cursor-agent': 'v2',
  'resource-procurement': 'v2',
  contracts: 'v2',
  analytics: 'v2',
  scraper: 'v2',
  notifications: 'v1',
  admin: 'v1',
  'package-pricing': 'v2',
  'digital-signature': 'v2',
  'titan-monitor': 'v1',
  'phase-launch': 'v1',
  'resource-management': 'v2',
  kpi: 'v2',
  'ai-memory': 'v2',
  recommendation: 'v2',
  'backup-recovery': 'v2',
  'integration-hub': 'v2',
  'load-balancer': 'v2',
  compliance: 'v2',
  gdpr: 'v2',
  'system-updater': 'v2',
  'api-gateway': 'v1',
  'audit-log': 'v1',
  'self-healing': 'v2',
  'workflow-chain': 'v2',
  automation: 'v2',
  billing: 'v2',
  payments: 'v2',
  'video-meetings': 'v2',
  /** Avatar koji ulazi u Zoom/Meet pozive (Recall webhook, /book, /session) — deo podrške na lansiranju. */
  'live-call-avatar': 'v2',
  'alert-system': 'v1',
  /** Baza znanja za AI podršku (paketi support-priority / support-dedicated). */
  'ai-rag': 'v2',
  'autonomy-loop': 'v2',
  'public-site': 'v2',
  'product-factory': 'v2',
  /** Internal financial decision engine — dry-run by default */
  reinvestment: 'v1',
  /** Observability / Admin Control Center — no spend authority */
  monitoring: 'v1',

  /*
   * Moduli iz nacrta (simulirane brojke, bez pravog izvora) — zaključani za upise na lansiranju.
   * Interni pozivi (npr. titanis iz isporuke lead-gen paketa) ne idu kroz HTTP i ne zavise od ovoga.
   */
  'titan-score': 'v3',
  'titan-master': 'v3',
  titanis: 'v3',
  titanix: 'v3',
  dominus360: 'v3',
  craftor: 'v3',
  omnitube: 'v3',
  omnigame: 'v3',
  'apex-predator': 'v3',
  'atina-system': 'v3',
  'sistem-naplate': 'v3',
  forge: 'v3',
  /** Čeka pravnu proveru (rotacija IP adresa za scraping). */
  'proxy-rotation': 'v3',
  /** Evidencija čvorova za horizontalno skaliranje; produkcija je jedan server. */
  scaling: 'v5',
};

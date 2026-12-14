/** Platform-created rows recording work that already happened (audit trail) — nothing to execute. */
export const RECORD_ONLY_TASK_TYPES: ReadonlySet<string> = new Set([
  'deliverable_fulfillment',
  'module_activation',
]);

/** Client/operator action items — they stay open until a person completes them; the worker must not close them. */
export const MANUAL_TASK_TYPES: ReadonlySet<string> = new Set([
  'setup_quick_onboarding',
  'lead_gen_ops',
  'support_window',
]);

export function isRecordOnlyTaskType(type: string): boolean {
  return RECORD_ONLY_TASK_TYPES.has(type);
}

export function isManualTaskType(type: string): boolean {
  return MANUAL_TASK_TYPES.has(type);
}

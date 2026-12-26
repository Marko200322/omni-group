const PLAN_SLUGS = ['starter', 'pro', 'enterprise'] as const;

type ParamReader = { get(name: string): string | null };

/** Plan checkout chosen on /pricing ("Start with Launch" → /register?plan=…), or null. */
export function planCheckoutPath(params: ParamReader): string | null {
  const plan = params.get('plan') ?? '';
  if (!(PLAN_SLUGS as readonly string[]).includes(plan)) return null;
  const cycle = params.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
  const currency = params.get('currency')?.toUpperCase() === 'EUR' ? 'EUR' : 'USD';
  return `/dashboard/billing?plan=${plan}&cycle=${cycle}&currency=${currency}`;
}

/**
 * Where to send a buyer after sign-up. An explicit ?next= wins, then the plan they picked,
 * and only then the API default (/dashboard), so the plan choice is not dropped.
 */
export function postRegisterDestination(input: {
  nextPath: string | null;
  planPath: string | null;
  redirectTo?: string | null;
}): string {
  return input.nextPath ?? input.planPath ?? input.redirectTo ?? '/dashboard';
}

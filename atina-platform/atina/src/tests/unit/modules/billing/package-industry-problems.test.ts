import { BASE_DELIVERABLE_CATALOG_HONEST } from '../../../../modules/billing/lib/base-deliverable-catalog';
import { listIndustryDocumentSubstanceSlugs } from '../../../../modules/billing/lib/industry-document-substance';
import {
  assertAllPackagesHaveProblemSpecs,
  getPackageIndustryContext,
  listPackageIndustryMatrix,
  listResolvedPackageIndustryProblems,
  PACKAGE_INDUSTRY_PAIN_TOPICS,
  PACKAGE_PROBLEM_SPECS,
} from '../../../../modules/billing/lib/package-industry-problems';
import { getMaintenanceTiersForPackage } from '../../../../modules/billing/lib/package-maintenance-tiers';

describe('package-industry-problems', () => {
  it('covers all base capability templates with problem specs', () => {
    expect(Object.keys(PACKAGE_PROBLEM_SPECS)).toHaveLength(BASE_DELIVERABLE_CATALOG_HONEST.length);
    expect(assertAllPackagesHaveProblemSpecs()).toEqual([]);
    for (const d of BASE_DELIVERABLE_CATALOG_HONEST) {
      expect(PACKAGE_PROBLEM_SPECS[d.id]).toBeDefined();
    }
  });

  it('tailors context per industry with maintenance rules', () => {
    const oneTime = getPackageIndustryContext('landing', 'marketing');
    expect(oneTime).not.toBeNull();
    expect(oneTime!.primaryProblem).toMatch(/marketing/i);
    expect(oneTime!.secondaryProblems.length).toBeGreaterThanOrEqual(4);
    // OmniTrix: primary + secondary = 5–10 client problems per package
    for (const d of BASE_DELIVERABLE_CATALOG_HONEST) {
      const spec = PACKAGE_PROBLEM_SPECS[d.id]!;
      const depth = 1 + spec.secondaryProblems.length;
      expect(depth).toBeGreaterThanOrEqual(5);
      expect(depth).toBeLessThanOrEqual(10);
    }
    const industrySkuProblems = listResolvedPackageIndustryProblems('landing__healthcare');
    expect(industrySkuProblems.length).toBeGreaterThanOrEqual(5);
    expect(industrySkuProblems.length).toBeLessThanOrEqual(10);
    expect(oneTime!.industrySolutionPitch.length).toBeGreaterThan(20);
    expect(oneTime!.maintenanceIncludedInPrice).toBe(false);
    expect(oneTime!.optionalMaintenanceTiers).toHaveLength(3);

    const monthly = getPackageIndustryContext('vertical-package', 'marketing');
    expect(monthly!.maintenanceIncludedInPrice).toBe(true);
    expect(monthly!.optionalMaintenanceTiers).toBeNull();
    expect(getMaintenanceTiersForPackage('vertical-package', 'monthly')).toBeNull();
  });

  it('returns full matrix for an industry', () => {
    const matrix = listPackageIndustryMatrix('development_it');
    expect(matrix).toHaveLength(BASE_DELIVERABLE_CATALOG_HONEST.length);
    const recommended = matrix.filter((p) => p.recommendedForIndustry);
    expect(recommended.length).toBeGreaterThan(0);
    expect(recommended.some((p) => p.deliverableId === 'integration')).toBe(true);
  });

  it('keeps healthcare vs construction problems distinct and free of GTM theater hooks', () => {
    const hc = listResolvedPackageIndustryProblems('landing__healthcare');
    const cn = listResolvedPackageIndustryProblems('landing__construction');
    expect(hc.length).toBeGreaterThanOrEqual(5);
    expect(cn.length).toBeGreaterThanOrEqual(5);
    expect(hc).not.toEqual(cn);
    expect(hc[0]).toMatch(/healthcare/i);
    expect(cn[0]).toMatch(/construction/i);
    const theater = /SMB market|Turnkey delivery|no platform resale|local lead generation/i;
    expect(hc.some((p) => theater.test(p))).toBe(false);
    expect(cn.some((p) => theater.test(p))).toBe(false);
  });

  it('does not list the buyer industry generic pains under an unrelated package', () => {
    const seo = listResolvedPackageIndustryProblems('seo-audit', 'admin_support');
    expect(seo[0]).toMatch(/Admin Support/);
    for (const unrelated of [
      'Founder stuck in inbox',
      'Calendar double-books across timezones',
      'Missed follow-ups',
      'No documented handoff for assistants',
      'Inbox backlog without triage SLA',
    ]) {
      expect(seo).not.toContain(unrelated);
    }
    expect(seo.slice(1)).toEqual(PACKAGE_PROBLEM_SPECS['seo-audit']!.secondaryProblems);

    const hcLanding = listResolvedPackageIndustryProblems('landing__healthcare');
    expect(hcLanding.some((p) => /front-desk|referral|PHI|no-show/i.test(p))).toBe(false);
    const cnLanding = listResolvedPackageIndustryProblems('landing__construction');
    expect(cnLanding.some((p) => /change order|budget overrun|closeout/i.test(p))).toBe(false);
  });

  it('does not repeat the industry word in the primary problem', () => {
    expect(getPackageIndustryContext('sales-enablement', 'sales')!.primaryProblem).toBe(
      'Sales team lacks scripts, hooks, and closing consistency',
    );
    expect(getPackageIndustryContext('sales-enablement', 'marketing')!.primaryProblem).toBe(
      'Marketing sales team lacks scripts, hooks, and closing consistency',
    );
  });

  it('tailors a package only with industry pains that match its topic', () => {
    const emails = listResolvedPackageIndustryProblems('email-marketing', 'admin_support');
    expect(emails).toContain('Missed follow-ups');
    expect(emails).not.toContain('Founder stuck in inbox');
    const reviews = listResolvedPackageIndustryProblems('reputation-management', 'home_services');
    expect(reviews).toContain('Few Google reviews');

    for (const industry of listIndustryDocumentSubstanceSlugs()) {
      for (const [id, spec] of Object.entries(PACKAGE_PROBLEM_SPECS)) {
        const ctx = getPackageIndustryContext(id, industry)!;
        const topic = PACKAGE_INDUSTRY_PAIN_TOPICS[id];
        const problems = listResolvedPackageIndustryProblems(id, industry);
        expect(problems.length).toBeGreaterThanOrEqual(5);
        expect(problems[0]).toBe(ctx.primaryProblem);
        for (const p of problems.slice(1)) {
          const own = spec.secondaryProblems.includes(p);
          if (!own) {
            expect({ id, industry, p, topicMatch: Boolean(topic?.test(p)) }).toEqual({
              id,
              industry,
              p,
              topicMatch: true,
            });
          }
        }
      }
    }
  });
});

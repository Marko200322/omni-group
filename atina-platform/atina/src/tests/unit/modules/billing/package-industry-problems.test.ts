import { readFileSync } from 'fs';
import { join } from 'path';
import { BASE_DELIVERABLE_CATALOG_HONEST } from '../../../../modules/billing/lib/base-deliverable-catalog';
import { INDUSTRY_CATEGORIES } from '../../../../modules/billing/lib/category-pricing';
import { industryBuyerPainsForPackage } from '../../../../modules/billing/lib/industry-buyer-pains';
import {
  assertAllPackagesHaveProblemSpecs,
  getPackageIndustryContext,
  listPackageIndustryMatrix,
  listResolvedPackageIndustryProblems,
  PACKAGE_PROBLEM_SPECS,
} from '../../../../modules/billing/lib/package-industry-problems';
import { getMaintenanceTiersForPackage } from '../../../../modules/billing/lib/package-maintenance-tiers';

/** Notes about our own deliverable files or rollout, which are not problems a buyer has. */
const DELIVERABLE_META =
  /\b(PDF|markdown|JSON|downloadable|workspace project|welcome pack|setup pack|kickoff ticket|artifact|scaffold|test gate|placeholder|module mapping|activation map|provisioned|SKUs?|CONFIGURATION REQUIRED|honest)\b/i;

function webSecondaryProblems(): Record<string, string[]> {
  const src = readFileSync(
    join(__dirname, '../../../../../../../apps/omnigroup-web/src/lib/package-problem-specs.ts'),
    'utf8',
  );
  const out: Record<string, string[]> = {};
  for (const m of src.matchAll(/\n {2}'?([a-z-]+)'?: \{\n\s+primary: [^\n]+\n\s+secondary: \[\n([\s\S]*?)\n\s+\],/g)) {
    out[m[1]!] = [...m[2]!.matchAll(/^\s+'((?:[^'\\]|\\.)*)',$/gm)].map((x) => x[1]!.replace(/\\'/g, "'"));
  }
  return out;
}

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

  it('does not list the buyer industry problems under an unrelated package', () => {
    const seo = listResolvedPackageIndustryProblems('seo-audit', 'admin_support');
    expect(seo[0]).toMatch(/Admin Support/);
    for (const unrelated of [
      'Winning clients depends on marketplaces that undercut on price',
      'Prospects who ask for a quote are not followed up',
      'Few public reviews or testimonials to show new clients',
      'New clients come only from referrals, with no steady pipeline',
    ]) {
      expect(seo).not.toContain(unrelated);
    }
    expect(seo.slice(1)).toEqual(PACKAGE_PROBLEM_SPECS['seo-audit']!.secondaryProblems);

    const hcLanding = listResolvedPackageIndustryProblems('landing__healthcare');
    expect(hcLanding.some((p) => /review|reminder|reception|front-desk|PHI/i.test(p))).toBe(false);
    const cnLanding = listResolvedPackageIndustryProblems('landing__construction');
    expect(cnLanding.some((p) => /review|follow|change order|budget overrun/i.test(p))).toBe(false);
  });

  it('does not repeat the industry word in the primary problem', () => {
    expect(getPackageIndustryContext('sales-enablement', 'sales')!.primaryProblem).toBe(
      'Sales team lacks scripts, hooks, and closing consistency',
    );
    expect(getPackageIndustryContext('sales-enablement', 'marketing')!.primaryProblem).toBe(
      'Marketing sales team lacks scripts, hooks, and closing consistency',
    );
  });

  it('leads with buyer problems the package addresses for launch-priority industries', () => {
    expect(listResolvedPackageIndustryProblems('reputation-management', 'home_services')).toContain(
      'Fewer recent Google reviews than competitors, so searchers call them first',
    );
    expect(listResolvedPackageIndustryProblems('landing', 'home_services')).toContain(
      'Customers who cannot reach you by phone have nowhere online to request a quote',
    );
    expect(listResolvedPackageIndustryProblems('email-marketing', 'legal_services')).toContain(
      'New enquiries wait hours for a first reply and hire the firm that answers first',
    );
    expect(listResolvedPackageIndustryProblems('setup-quick', 'finance_accounting')).toContain(
      'Collecting records from clients before each deadline means chasing by email and phone',
    );
    expect(listResolvedPackageIndustryProblems('seo-audit', 'ecommerce')).toContain(
      'Product pages load slowly on mobile and lose shoppers',
    );
    expect(listResolvedPackageIndustryProblems('email-marketing', 'beauty')).toContain(
      'No-shows and last-minute cancellations leave empty chairs',
    );
    expect(listResolvedPackageIndustryProblems('white-label-setup', 'marketing')).toContain(
      'Cannot add websites, landing pages or SEO audits to the offer without hiring',
    );
    expect(getPackageIndustryContext('landing', 'healthcare')!.industryPainPoints[0]).toBe(
      'New patients choose practices with more and better Google reviews',
    );
  });

  it('tailors every package × industry only with buyer problems mapped to that package', () => {
    const industries = INDUSTRY_CATEGORIES.map((c) => c.slug);
    expect(industries).toHaveLength(50);
    for (const industry of industries) {
      for (const [id, spec] of Object.entries(PACKAGE_PROBLEM_SPECS)) {
        const ctx = getPackageIndustryContext(id, industry)!;
        const mapped = industryBuyerPainsForPackage(industry, id);
        const problems = listResolvedPackageIndustryProblems(id, industry);
        expect(problems.length).toBeGreaterThanOrEqual(5);
        expect(problems[0]).toBe(ctx.primaryProblem);
        for (const p of problems.slice(1)) {
          const own = spec.secondaryProblems.includes(p);
          if (!own) {
            expect({ id, industry, p, mapped: mapped.includes(p) }).toEqual({
              id,
              industry,
              p,
              mapped: true,
            });
          }
        }
      }
    }
  });

  it('lists buyer problems, not notes about our own deliverable files', () => {
    for (const [id, spec] of Object.entries(PACKAGE_PROBLEM_SPECS)) {
      for (const text of spec.secondaryProblems) {
        expect({ id, text, meta: DELIVERABLE_META.test(text) }).toEqual({ id, text, meta: false });
      }
    }
    expect(PACKAGE_PROBLEM_SPECS.audit!.secondaryProblems).not.toContain('Markdown source not available for editing');
    expect(PACKAGE_PROBLEM_SPECS.integration!.secondaryProblems).not.toContain('Config JSON not downloadable');
  });

  it('keeps the web offer-card problem lists identical to these secondary problems', () => {
    const web = webSecondaryProblems();
    for (const [id, spec] of Object.entries(PACKAGE_PROBLEM_SPECS)) {
      expect({ id, secondary: web[id] }).toEqual({ id, secondary: spec.secondaryProblems });
    }
  });
});

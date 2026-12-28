/** setup-custom production-deploy-manifest.json is a client artifact: no host internals. */
import { buildProductionDeployRunbook } from '../../modules/billing/lib/deliverable-handlers/artifact-helpers';
import { config } from '../../config';

describe('production deploy runbook (setup-custom manifest)', () => {
  it('keeps only deploy-prep status flags and never our host paths, URLs or admin email', () => {
    const runbook = buildProductionDeployRunbook({
      clientName: 'Client GmbH',
      deliverableId: 'setup-custom',
      deployPrep: {
        skipped: false,
        local: true,
        repoPath: '/srv/omni-group',
        steps: [{ step: 'git_status', status: 'ok', dirtyFiles: 3 }],
        error: 'ENOENT /srv/omni-group/.git',
        sslProvisioned: false,
        domainConfigured: false,
      },
    });

    expect(runbook.deployPrep).toEqual({ skipped: false, sslProvisioned: false, domainConfigured: false });
    expect(runbook.deployPrepStatus).toBe('ran');
    const blob = JSON.stringify(runbook);
    for (const leak of ['/srv/omni-group', 'git_status', 'ENOENT', 'api.example.com', config.admin.email]) {
      expect(blob).not.toContain(leak);
    }
    if (config.app.url) expect(blob).not.toContain(config.app.url);
    expect(blob).toContain('YOUR_DOMAIN');
  });
});

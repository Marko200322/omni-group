jest.mock('../../database/connection', () => ({
  pool: { query: jest.fn(), connect: jest.fn(), end: jest.fn() },
}));

import { clientSiteTagline } from '../../modules/product-factory/service/product-factory.service';
import { getCategoryDeliveryProfile } from '../../modules/autonomy-loop/lib/vertical-delivery-profiles';

describe('client site tagline and SEO description', () => {
  it('describes the client, not our delivery pitch or its disclaimers', () => {
    const tagline = clientSiteTagline({ brandTitle: 'Buyer GmbH', nicheLabel: 'Healthcare' });
    expect(tagline).toBe('Buyer GmbH — healthcare with clear offers and a real contact path.');
    for (const slug of ['professional', 'healthcare', 'legal', 'finance']) {
      const pitch = getCategoryDeliveryProfile(slug).valuePropTemplate.replace('{niche}', 'Healthcare');
      expect(tagline).not.toContain(pitch);
    }
    expect(tagline).not.toMatch(/platform resale|medical advice|HIPAA|Portal, landing/i);
  });

  it('the scaffolded site uses the tagline as its SEO description', () => {
    const fs = jest.requireActual<typeof import('fs')>('fs');
    const source = fs.readFileSync(
      require.resolve('../../modules/product-factory/service/product-factory.service'),
      'utf8',
    );
    expect(source).toMatch(/seo: \{\s*title: brandTitle,\s*description: tagline,/);
    expect(source).not.toMatch(/description: opts\.verticalPack\?\.valueProp/);
  });
});

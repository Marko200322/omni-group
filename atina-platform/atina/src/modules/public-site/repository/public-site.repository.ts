import { query } from '../../../database/connection';

export type ClientPublicSiteRow = {
  id: string;
  owner_user_id: string;
  project_id: string | null;
  slug: string;
  custom_domain: string | null;
  title: string;
  tagline: string | null;
  site_type: string;
  branding: Record<string, unknown>;
  pages: unknown[];
  status: string;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
  custom_domain_verified_at?: Date | null;
  /** Joined from product_factory_projects where a query selects it. */
  deliverable_id?: string | null;
};

export type ClientSubscriptionSiteRow = ClientPublicSiteRow & {
  order_payment_id: string | null;
  subscription: unknown;
};

export class PublicSiteRepository {
  async listPublishedSolutions(input: {
    page: number;
    limit: number;
    category?: string;
    q?: string;
  }) {
    const offset = (input.page - 1) * input.limit;
    const params: unknown[] = [];
    let where = `WHERE EXISTS (
      SELECT 1 FROM generated_artifacts ga
      WHERE ga.vertical_slug = iv.slug AND ga.artifact_type = 'page_tsx'
    )`;
    if (input.category?.trim()) {
      params.push(input.category.trim().toLowerCase());
      where += ` AND iv.category = $${params.length}`;
    }
    if (input.q?.trim()) {
      params.push(`%${input.q.trim().toLowerCase()}%`);
      where += ` AND (LOWER(iv.name) LIKE $${params.length} OR LOWER(iv.slug) LIKE $${params.length})`;
    }

    const countSql = `SELECT COUNT(*)::int AS total FROM industry_verticals iv ${where}`;
    const { rows: countRows } = await query<{ total: number }>(countSql, params);
    const total = countRows[0]?.total ?? 0;

    params.push(input.limit, offset);
    const listSql = `
      SELECT iv.slug, iv.category, iv.name, iv.status, iv.research_data, iv.updated_at
      FROM industry_verticals iv
      ${where}
      ORDER BY iv.priority_score DESC, iv.name ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`;
    const { rows } = await query<{
      slug: string;
      category: string;
      name: string;
      status: string;
      research_data: Record<string, unknown>;
      updated_at: Date;
    }>(listSql, params);

    return { rows, total, page: input.page, limit: input.limit };
  }

  async getVerticalBySlug(slug: string) {
    const { rows } = await query<{
      slug: string;
      category: string;
      name: string;
      status: string;
      research_data: Record<string, unknown>;
    }>(`SELECT slug, category, name, status, research_data FROM industry_verticals WHERE slug = $1 LIMIT 1`, [
      slug,
    ]);
    return rows[0] ?? null;
  }

  async getClientSiteByProject(projectId: string) {
    const { rows } = await query<ClientPublicSiteRow>(
      `SELECT * FROM client_public_sites WHERE project_id = $1 LIMIT 1`,
      [projectId],
    );
    return rows[0] ?? null;
  }

  async getPublishedClientSite(slug: string) {
    const { rows } = await query<ClientPublicSiteRow>(
      `SELECT * FROM client_public_sites WHERE slug = $1 AND status = 'published' LIMIT 1`,
      [slug],
    );
    return rows[0] ?? null;
  }

  async createClientSite(input: {
    ownerUserId: string;
    projectId?: string | null;
    slug: string;
    title: string;
    tagline?: string | null;
    siteType: string;
    branding?: Record<string, unknown>;
    pages?: unknown[];
    publish?: boolean;
  }) {
    const publishedAt = input.publish ? new Date() : null;
    const status = input.publish ? 'published' : 'draft';
    const { rows } = await query<ClientPublicSiteRow>(
      `INSERT INTO client_public_sites
        (owner_user_id, project_id, slug, title, tagline, site_type, branding, pages, status, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
       RETURNING *`,
      [
        input.ownerUserId,
        input.projectId ?? null,
        input.slug,
        input.title,
        input.tagline ?? null,
        input.siteType,
        JSON.stringify(input.branding ?? {}),
        JSON.stringify(input.pages ?? []),
        status,
        publishedAt,
      ],
    );
    return rows[0];
  }

  async setClientSiteStatus(slug: string, ownerUserId: string, publish: boolean) {
    const status = publish ? 'published' : 'draft';
    const { rows } = await query<ClientPublicSiteRow>(
      `UPDATE client_public_sites
       SET status = $3, published_at = CASE WHEN $3 = 'published' THEN COALESCE(published_at, NOW()) ELSE NULL END, updated_at = NOW()
       WHERE slug = $1 AND owner_user_id = $2
       RETURNING *`,
      [slug, ownerUserId, status],
    );
    return rows[0] ?? null;
  }

  async updateClientSiteContent(
    slug: string,
    ownerUserId: string,
    input: {
      title: string;
      tagline?: string | null;
      branding?: Record<string, unknown>;
      pages?: unknown[];
    },
  ) {
    const { rows } = await query<ClientPublicSiteRow>(
      `UPDATE client_public_sites
       SET title = $3,
           tagline = $4,
           branding = COALESCE($5::jsonb, branding),
           pages = COALESCE($6::jsonb, pages),
           updated_at = NOW()
       WHERE slug = $1 AND owner_user_id = $2
       RETURNING *`,
      [
        slug,
        ownerUserId,
        input.title,
        input.tagline ?? null,
        input.branding ? JSON.stringify(input.branding) : null,
        input.pages ? JSON.stringify(input.pages) : null,
      ],
    );
    return rows[0] ?? null;
  }

  /**
   * Re-running a paid delivery publishes fresh slugs; sites the same payment published before
   * `createdBefore` are archived so only the newest run stays public (and in the sitemap feed).
   */
  async archiveSupersededPaymentSites(paymentId: string, createdBefore: Date): Promise<string[]> {
    const { rows } = await query<{ slug: string }>(
      `UPDATE client_public_sites s
       SET status = 'archived', published_at = NULL, updated_at = NOW()
       FROM product_factory_projects p
       WHERE s.project_id = p.id
         AND p.metadata->>'paymentId' = $1
         AND s.created_at < $2
         AND s.status = 'published'
       RETURNING s.slug`,
      [paymentId, createdBefore],
    );
    return rows.map((r) => r.slug);
  }

  async listPublishedClientSites(limit = 500): Promise<ClientPublicSiteRow[]> {
    const { rows } = await query<ClientPublicSiteRow>(
      `SELECT * FROM client_public_sites
       WHERE status = 'published'
       ORDER BY updated_at DESC
       LIMIT $1`,
      [limit],
    );
    return rows;
  }

  async listByOwner(ownerUserId: string, limit = 20): Promise<ClientPublicSiteRow[]> {
    const { rows } = await query<ClientPublicSiteRow>(
      `SELECT s.id, s.owner_user_id, s.project_id, s.slug, s.title, s.tagline, s.site_type, s.status,
              s.published_at, s.created_at, s.updated_at, s.custom_domain, s.custom_domain_verified_at,
              p.deliverable_id
       FROM client_public_sites s
       LEFT JOIN product_factory_projects p ON p.id = s.project_id
       WHERE s.owner_user_id = $1
       ORDER BY s.updated_at DESC
       LIMIT $2`,
      [ownerUserId, limit],
    );
    return rows;
  }

  async listOwnerSitesWithOrder(
    ownerUserId: string,
  ): Promise<Array<ClientPublicSiteRow & { order_payment_id: string | null }>> {
    const { rows } = await query<ClientPublicSiteRow & { order_payment_id: string | null }>(
      `SELECT s.*, p.deliverable_id, p.metadata->>'paymentId' AS order_payment_id
       FROM client_public_sites s
       JOIN product_factory_projects p ON p.id = s.project_id
       WHERE s.owner_user_id = $1`,
      [ownerUserId],
    );
    return rows;
  }

  async listOwnerSubscriptionSites(ownerUserId: string): Promise<ClientSubscriptionSiteRow[]> {
    const { rows } = await query<ClientSubscriptionSiteRow>(
      `SELECT s.*, p.deliverable_id, p.metadata->>'paymentId' AS order_payment_id,
              p.metadata->'subscription' AS subscription
       FROM client_public_sites s
       JOIN product_factory_projects p ON p.id = s.project_id
       WHERE s.owner_user_id = $1`,
      [ownerUserId],
    );
    return rows;
  }

  async getProjectSubscriptionState(projectId: string): Promise<unknown> {
    const { rows } = await query<{ subscription: unknown }>(
      `SELECT metadata->'subscription' AS subscription FROM product_factory_projects WHERE id = $1`,
      [projectId],
    );
    return rows[0]?.subscription ?? null;
  }

  /** Compare-and-set: false when another payment changed the periods since `previous` was read. */
  async writeProjectSubscriptionState(projectId: string, previous: unknown, next: unknown): Promise<boolean> {
    const { rows } = await query<{ id: string }>(
      `UPDATE product_factory_projects
       SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{subscription}', $3::jsonb, true),
           updated_at = NOW()
       WHERE id = $1 AND (metadata->'subscription') IS NOT DISTINCT FROM $2::jsonb
       RETURNING id`,
      [projectId, previous == null ? null : JSON.stringify(previous), JSON.stringify(next)],
    );
    return rows.length > 0;
  }

  async getOwnedClientSite(slug: string, ownerUserId: string): Promise<ClientPublicSiteRow | null> {
    const { rows } = await query<ClientPublicSiteRow>(
      `SELECT s.*, p.deliverable_id
       FROM client_public_sites s
       LEFT JOIN product_factory_projects p ON p.id = s.project_id
       WHERE s.slug = $1 AND s.owner_user_id = $2
       LIMIT 1`,
      [slug, ownerUserId],
    );
    return rows[0] ?? null;
  }

  /** Changing the domain always clears verification; a new DNS check is required. */
  async setCustomDomain(siteId: string, domain: string | null): Promise<ClientPublicSiteRow | null> {
    const { rows } = await query<ClientPublicSiteRow>(
      `UPDATE client_public_sites
       SET custom_domain = $2, custom_domain_verified_at = NULL, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [siteId, domain],
    );
    return rows[0] ?? null;
  }

  async markCustomDomainVerified(siteId: string, domain: string): Promise<ClientPublicSiteRow | null> {
    const { rows } = await query<ClientPublicSiteRow>(
      `UPDATE client_public_sites
       SET custom_domain_verified_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND LOWER(custom_domain) = $2
       RETURNING *`,
      [siteId, domain],
    );
    return rows[0] ?? null;
  }

  async getClientSiteBySlug(slug: string): Promise<ClientPublicSiteRow | null> {
    const { rows } = await query<ClientPublicSiteRow>(`SELECT * FROM client_public_sites WHERE slug = $1 LIMIT 1`, [
      slug,
    ]);
    return rows[0] ?? null;
  }

  async setClientSiteStatusById(siteId: string, publish: boolean): Promise<ClientPublicSiteRow | null> {
    const { rows } = await query<ClientPublicSiteRow>(
      `UPDATE client_public_sites
       SET status = $2, published_at = CASE WHEN $2 = 'published' THEN COALESCE(published_at, NOW()) ELSE NULL END, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [siteId, publish ? 'published' : 'draft'],
    );
    return rows[0] ?? null;
  }

  async replaceClientSitePages(siteId: string, pages: unknown[]): Promise<ClientPublicSiteRow | null> {
    const { rows } = await query<ClientPublicSiteRow>(
      `UPDATE client_public_sites SET pages = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [siteId, JSON.stringify(pages)],
    );
    return rows[0] ?? null;
  }

  async findLiveSiteByCustomDomain(hosts: string[]): Promise<ClientPublicSiteRow | null> {
    if (!hosts.length) return null;
    const { rows } = await query<ClientPublicSiteRow>(
      `SELECT * FROM client_public_sites
       WHERE LOWER(custom_domain) = ANY($1::text[])
         AND custom_domain_verified_at IS NOT NULL
         AND status = 'published'
       LIMIT 1`,
      [hosts],
    );
    return rows[0] ?? null;
  }

  async createShopOrder(input: {
    siteId: string;
    ownerUserId: string;
    buyerName: string;
    buyerEmail: string;
    buyerPhone?: string | null;
    items: unknown[];
    totalEur: number;
    subtotalEur?: number;
    taxEur?: number;
    shippingEur?: number;
    taxRatePercent?: number;
    totals?: Record<string, unknown>;
    paymentReference: string;
    notes?: string | null;
  }) {
    const { rows } = await query<{
      id: string;
      payment_reference: string;
      total_eur: string;
      subtotal_eur: string | null;
      tax_eur: string;
      shipping_eur: string;
      status: string;
    }>(
      `INSERT INTO client_site_orders
         (site_id, owner_user_id, buyer_name, buyer_email, buyer_phone, items, total_eur,
          subtotal_eur, tax_eur, shipping_eur, tax_rate_percent, totals, payment_reference, notes)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12::jsonb, $13, $14)
       RETURNING id, payment_reference, total_eur, subtotal_eur, tax_eur, shipping_eur, status`,
      [
        input.siteId,
        input.ownerUserId,
        input.buyerName,
        input.buyerEmail,
        input.buyerPhone ?? null,
        JSON.stringify(input.items),
        input.totalEur,
        input.subtotalEur ?? input.totalEur,
        input.taxEur ?? 0,
        input.shippingEur ?? 0,
        input.taxRatePercent ?? 0,
        JSON.stringify(input.totals ?? {}),
        input.paymentReference,
        input.notes ?? null,
      ],
    );
    return rows[0];
  }

  async updateShopOrderStripe(orderId: string, sessionId: string): Promise<void> {
    await query(
      `UPDATE client_site_orders
       SET payment_method = 'stripe', stripe_checkout_session_id = $2, updated_at = NOW()
       WHERE id = $1`,
      [orderId, sessionId],
    );
  }

  async confirmShopOrder(orderId: string): Promise<void> {
    await query(
      `UPDATE client_site_orders SET status = 'confirmed', updated_at = NOW() WHERE id = $1`,
      [orderId],
    );
  }

  async getShopOrderById(orderId: string) {
    const { rows } = await query<{
      id: string;
      site_id: string;
      owner_user_id: string;
      buyer_email: string;
      total_eur: string;
      status: string;
    }>(`SELECT id, site_id, owner_user_id, buyer_email, total_eur, status FROM client_site_orders WHERE id = $1`, [
      orderId,
    ]);
    return rows[0] ?? null;
  }

  async updateSiteBranding(siteId: string, branding: Record<string, unknown>): Promise<void> {
    await query(
      `UPDATE client_public_sites SET branding = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [siteId, JSON.stringify(branding)],
    );
  }

  async listShopOrdersByOwner(ownerUserId: string, limit = 50) {
    const { rows } = await query<{
      id: string;
      site_id: string;
      site_slug: string;
      site_title: string;
      buyer_name: string;
      buyer_email: string;
      items: unknown;
      total_eur: string;
      subtotal_eur: string | null;
      tax_eur: string;
      shipping_eur: string;
      tax_rate_percent: string;
      totals: Record<string, unknown>;
      status: string;
      payment_method: string;
      payment_reference: string | null;
      notes: string | null;
      created_at: Date;
    }>(
      `SELECT o.id, o.site_id, s.slug AS site_slug, s.title AS site_title,
              o.buyer_name, o.buyer_email, o.items, o.total_eur,
              o.subtotal_eur, o.tax_eur, o.shipping_eur, o.tax_rate_percent, o.totals,
              o.status, o.payment_method, o.payment_reference, o.notes, o.created_at
       FROM client_site_orders o
       JOIN client_public_sites s ON s.id = o.site_id
       WHERE o.owner_user_id = $1
       ORDER BY o.created_at DESC
       LIMIT $2`,
      [ownerUserId, limit],
    );
    return rows;
  }

  async listShopOrdersBySite(slug: string, ownerUserId: string, limit = 50) {
    const { rows } = await query<{
      id: string;
      site_id: string;
      site_slug: string;
      site_title: string;
      buyer_name: string;
      buyer_email: string;
      items: unknown;
      total_eur: string;
      subtotal_eur: string | null;
      tax_eur: string;
      shipping_eur: string;
      tax_rate_percent: string;
      totals: Record<string, unknown>;
      status: string;
      payment_method: string;
      payment_reference: string | null;
      notes: string | null;
      created_at: Date;
    }>(
      `SELECT o.id, o.site_id, s.slug AS site_slug, s.title AS site_title,
              o.buyer_name, o.buyer_email, o.items, o.total_eur,
              o.subtotal_eur, o.tax_eur, o.shipping_eur, o.tax_rate_percent, o.totals,
              o.status, o.payment_method, o.payment_reference, o.notes, o.created_at
       FROM client_site_orders o
       JOIN client_public_sites s ON s.id = o.site_id
       WHERE s.slug = $1 AND o.owner_user_id = $2
       ORDER BY o.created_at DESC
       LIMIT $3`,
      [slug, ownerUserId, limit],
    );
    return rows;
  }
}

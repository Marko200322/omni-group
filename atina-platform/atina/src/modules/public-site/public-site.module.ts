import { Router } from 'express';
import { IModule } from '../../core/ModuleRegistry';
import { authenticate, requireAdmin } from '../../api/middleware/auth.middleware';
import { validateBody, validateParams, validateQuery } from '../../api/middleware/validate.middleware';
import { StrictEmptyBodyDto } from '../../api/dto/strict-empty-body.dto';
import { StrictEmptyQueryDto } from '../../api/dto/strict-empty-query.dto';
import {
  ClientSiteSlugParamDto,
  CreateClientSiteDto,
  ListPublishedClientSitesQueryDto,
  ListSolutionsQueryDto,
  PublishClientSiteDto,
  ClientSiteShopOrderDto,
  VerticalSlugParamDto,
  CustomDomainAllowedQueryDto,
  CustomDomainParamDto,
  SetCustomDomainDto,
  ClientSitePageParamDto,
  AdminUpdateClientSitePageDto,
} from './dto/public-site.dto';
import { PublicSiteController } from './controller/public-site.controller';

/** Javni marketing sajtovi — autonomy vertikale + klijentski multi-tenant sajtovi. */
export class PublicSiteModule implements IModule {
  name = 'Public Site';
  slug = 'public-site';
  version = '1.0.0';
  isCore = false;
  router: Router;
  private readonly controller = new PublicSiteController();

  constructor() {
    this.router = Router();
  }

  async initialize(): Promise<void> {
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Javno — bez auth (marketing landings)
    this.router.get(
      '/solutions',
      validateQuery(ListSolutionsQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.listSolutions,
    );
    this.router.get(
      '/solutions/:slug',
      validateParams(VerticalSlugParamDto),
      validateQuery(StrictEmptyBodyDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getSolution,
    );
    this.router.get(
      '/client-sites/mine',
      authenticate,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.listMyClientSites,
    );
    this.router.get(
      '/client-sites/mine/orders',
      authenticate,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.listMyShopOrders,
    );
    this.router.get(
      '/client-sites',
      validateQuery(ListPublishedClientSitesQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.listPublishedClientSites,
    );
    this.router.get(
      '/client-sites/:slug',
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyBodyDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getClientSite,
    );
    this.router.get(
      '/client-sites/:slug/orders',
      authenticate,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.listSiteShopOrders,
    );
    this.router.post(
      '/client-sites/:slug/orders',
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(ClientSiteShopOrderDto),
      this.controller.placeShopOrder,
    );

    // Autentifikovano — kreiranje klijentskog sajta
    this.router.post(
      '/client-sites',
      authenticate,
      validateQuery(StrictEmptyBodyDto),
      validateBody(CreateClientSiteDto),
      this.controller.createClientSite,
    );
    this.router.patch(
      '/client-sites/:slug/publish',
      authenticate,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyBodyDto),
      validateBody(PublishClientSiteDto),
      this.controller.publishClientSite,
    );

    // Custom domains (website-subscription): owner connects + verifies; Caddy and the web host route read.
    this.router.get(
      '/custom-domains/allowed',
      validateQuery(CustomDomainAllowedQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.customDomainAllowed,
    );
    this.router.get(
      '/custom-domains/:domain/site',
      validateParams(CustomDomainParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getClientSiteByDomain,
    );
    this.router.get(
      '/client-sites/:slug/custom-domain',
      authenticate,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getCustomDomain,
    );
    this.router.put(
      '/client-sites/:slug/custom-domain',
      authenticate,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(SetCustomDomainDto),
      this.controller.setCustomDomain,
    );
    this.router.delete(
      '/client-sites/:slug/custom-domain',
      authenticate,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.removeCustomDomain,
    );
    this.router.post(
      '/client-sites/:slug/custom-domain/verify',
      authenticate,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.verifyCustomDomain,
    );

    // Staff — monthly edits for subscription sites
    this.router.patch(
      '/admin/client-sites/:slug/pages/:pageSlug',
      authenticate,
      requireAdmin,
      validateParams(ClientSitePageParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(AdminUpdateClientSitePageDto),
      this.controller.adminUpdateClientSitePage,
    );
    this.router.patch(
      '/admin/client-sites/:slug/publish',
      authenticate,
      requireAdmin,
      validateParams(ClientSiteSlugParamDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(PublishClientSiteDto),
      this.controller.adminSetClientSitePublished,
    );
  }
}

import { Request, Response } from 'express';
import { sendCreated, sendError, sendSuccess } from '../../../utils/response';
import { PublicSiteService } from '../service/public-site.service';

export class PublicSiteController {
  constructor(private readonly service = new PublicSiteService()) {}

  listSolutions = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.listSolutions(req.query as never), 'Public solutions');
  };

  getSolution = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.getSolution(req.params.slug), 'Solution landing');
  };

  getClientSite = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.getClientSite(req.params.slug), 'Client public site');
  };

  listPublishedClientSites = async (req: Request, res: Response): Promise<void> => {
    const limit = Number((req.query as { limit?: number }).limit ?? 100);
    sendSuccess(
      res,
      await this.service.listPublishedClientSitesIndex(limit),
      'Published client sites',
    );
  };

  createClientSite = async (req: Request, res: Response): Promise<void> => {
    sendCreated(res, await this.service.createClientSite(req.user!.userId, req.body), 'Client site created');
  };

  publishClientSite = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(
      res,
      await this.service.publishClientSite(req.user!.userId, req.params.slug, req.body.publish),
      'Client site updated',
    );
  };

  listMyClientSites = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.listMyClientSites(req.user!.userId), 'Client sites');
  };

  listMyShopOrders = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.listMyShopOrders(req.user!.userId), 'Shop orders');
  };

  listSiteShopOrders = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(
      res,
      await this.service.listSiteShopOrders(req.user!.userId, req.params.slug),
      'Site shop orders',
    );
  };

  placeShopOrder = async (req: Request, res: Response): Promise<void> => {
    sendCreated(res, await this.service.placeShopOrder(req.params.slug, req.body), 'Order placed');
  };

  getCustomDomain = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.getCustomDomain(req.user!.userId, req.params.slug), 'Custom domain');
  };

  setCustomDomain = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(
      res,
      await this.service.setCustomDomain(req.user!.userId, req.params.slug, req.body.domain),
      'Custom domain saved',
    );
  };

  removeCustomDomain = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.removeCustomDomain(req.user!.userId, req.params.slug), 'Custom domain removed');
  };

  verifyCustomDomain = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.verifyCustomDomain(req.user!.userId, req.params.slug), 'Custom domain checked');
  };

  /** Any 2xx tells Caddy to issue a certificate; 404 refuses. */
  customDomainAllowed = async (req: Request, res: Response): Promise<void> => {
    const domain = String((req.query as { domain?: string }).domain ?? '');
    if (await this.service.isCustomDomainAllowed(domain)) {
      sendSuccess(res, { allowed: true }, 'Custom domain allowed');
      return;
    }
    sendError(res, 'Domain not allowed', 404, 'NOT_FOUND');
  };

  adminUpdateClientSitePage = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(
      res,
      await this.service.adminUpdateClientSitePage(req.params.slug, req.params.pageSlug, req.body),
      'Client site page updated',
    );
  };

  adminSetClientSitePublished = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(
      res,
      await this.service.adminSetClientSitePublished(req.params.slug, req.body.publish),
      'Client site updated',
    );
  };

  getClientSiteByDomain = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.getClientSiteByDomain(req.params.domain), 'Client public site');
  };
}

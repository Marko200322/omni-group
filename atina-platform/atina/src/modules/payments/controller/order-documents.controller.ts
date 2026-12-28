import { Request, Response } from 'express';
import { sendCreated, sendSuccess } from '../../../utils/response';
import { clientRequestMeta } from '../../../utils/client-request-meta';
import { orderDocuments, type OrderDocumentsService } from '../service/order-documents.service';

type Variant = 'issued' | 'signed' | 'audit';

export class OrderDocumentsController {
  constructor(private readonly service: OrderDocumentsService = orderDocuments) {}

  list = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, { documents: await this.service.listForUser(req.user!.userId) });
  };

  download = async (req: Request, res: Response): Promise<void> => {
    const variant = ((req.query.variant as string | undefined) ?? 'issued') as Variant;
    const file = await this.service.readPdf(req.user!.userId, req.params.documentId, variant);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(file.content);
  };

  accept = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.acceptByClick(req.user!.userId, req.params.documentId, clientRequestMeta(req));
    sendSuccess(res, result, 'Contract accepted');
  };

  esignWebhook = async (req: Request, res: Response): Promise<void> => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
    const result = await this.service.handleEsignWebhook(req.params.provider, raw, req.headers);
    sendSuccess(res, result, 'Webhook received');
  };

  issuePartnerAgreement = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.issuePartnerAgreement(req.body);
    sendCreated(res, result, 'Partner agreement issued');
  };
}

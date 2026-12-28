import { Request, Response } from 'express';
import { sendCreated, sendSuccess } from '../../../utils/response';
import { GdprService } from '../service/gdpr.service';
import { GdprDataSubjectService } from '../service/gdpr-data-subject.service';

export class GdprController {
  private readonly service = new GdprService();
  private readonly dataSubject = new GdprDataSubjectService();

  create = async (req: Request, res: Response): Promise<void> => {
    const d = req.body;
    const row = await this.service.create(req.user!.userId, d.requestType, d.payload);
    sendCreated(res, row, 'GDPR request submitted');
  };

  listMine = async (req: Request, res: Response): Promise<void> => {
    const rows = await this.service.listForUser(req.user!.userId);
    sendSuccess(res, rows);
  };

  listAll = async (_req: Request, res: Response): Promise<void> => {
    const rows = await this.service.listAll();
    sendSuccess(res, rows);
  };

  process = async (req: Request, res: Response): Promise<void> => {
    const d = req.body;
    const row = await this.service.process(req.params.id, d.status, d.response);
    sendSuccess(res, row, 'GDPR request processed');
  };

  exportUser = async (req: Request, res: Response): Promise<void> => {
    const data = await this.dataSubject.exportUser(req.params.userId);
    res.setHeader('Content-Disposition', `attachment; filename="gdpr-export-${req.params.userId}.json"`);
    sendSuccess(res, data);
  };

  eraseUser = async (req: Request, res: Response): Promise<void> => {
    const d = req.body;
    const result = await this.dataSubject.eraseUser(req.params.userId, {
      confirmEmail: d.confirmEmail,
      requestId: d.requestId,
      reason: d.reason,
      actorUserId: req.user!.userId,
    });
    sendSuccess(res, result, 'Account anonymized; invoices and contracts retained');
  };
}

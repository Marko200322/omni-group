import { Request, Response } from 'express';
import { sendCreated, sendSuccess } from '../../../utils/response';
import { OutreachService } from '../service/outreach.service';
import { OutboundQueueService } from '../../autonomy-loop/service/outbound-queue.service';

function unsubscribePage(ok: boolean): string {
  const title = ok ? 'Abgemeldet / Unsubscribed' : 'Link ungültig / Invalid link';
  const body = ok
    ? '<p>Sie erhalten keine weiteren E-Mails von uns.</p><p>You will not receive any further emails from us.</p>'
    : '<p>Dieser Abmeldelink ist ungültig. Antworten Sie einfach auf unsere E-Mail mit „Abmelden“.</p><p>This unsubscribe link is invalid. Reply to our email with "unsubscribe" instead.</p>';
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${title}</title></head><body style="font-family:sans-serif;max-width:560px;margin:48px auto;padding:0 16px"><h1 style="font-size:20px">${title}</h1>${body}</body></html>`;
}

export class OutreachController {
  private readonly service = new OutreachService();
  private readonly outbound = new OutboundQueueService();

  /** Public: GET (link in footer) and POST (RFC 8058 one-click from the mail client) both unsubscribe. */
  unsubscribe = async (req: Request, res: Response): Promise<void> => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    let ok = true;
    try {
      await this.outbound.unsubscribeByToken(token, req.method === 'POST' ? 'one_click' : 'unsubscribe_link');
    } catch {
      ok = false;
    }
    res.status(ok ? 200 : 400).type('html').send(unsubscribePage(ok));
  };

  status = async (_req: Request, res: Response): Promise<void> => {
    const data = await this.service.status();
    sendSuccess(res, data);
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const data = await this.service.list(req.user!.userId);
    sendSuccess(res, data);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const data = await this.service.create(req.user!.userId, req.body);
    sendCreated(res, data, 'Outreach workspace created');
  };

  run = async (req: Request, res: Response): Promise<void> => {
    const idempotencyKey = req.header('Idempotency-Key');
    const data = await this.service.run(req.params.id, req.user!.userId, req.body, idempotencyKey);
    sendSuccess(res, data, 'Outreach run completed');
  };
}

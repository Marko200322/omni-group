#!/usr/bin/env node
/**
 * Local PayPal REST mock for end-to-end checkout tests without sandbox credentials.
 * Point Atina at it with PAYPAL_API_BASE_URL=http://127.0.0.1:4599 (ignored when NODE_ENV=production).
 *
 * Covers what Atina calls: OAuth token, Orders v2 create/get/capture (PayPal-Request-Id idempotency,
 * ORDER_NOT_APPROVED / ORDER_ALREADY_CAPTURED / INSTRUMENT_DECLINED), verify-webhook-signature, plus a buyer
 * approval page and outgoing webhooks signed so that only this mock's verify endpoint accepts them.
 *
 *   PAYPAL_MOCK_PORT=4599 PAYPAL_MOCK_WEBHOOK_URL=http://127.0.0.1:3000/api/v1/payments/paypal/webhook \
 *     node scripts/paypal-mock-server.mjs
 *
 * Test hooks: GET /mock/events (sent webhooks and Atina's answers), POST /mock/refund/:captureId,
 * POST /mock/webhook/replay/:eventId (re-deliver the same event id).
 */
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';

const PORT = Number(process.env.PAYPAL_MOCK_PORT || 4599);
const PUBLIC_URL = (process.env.PAYPAL_MOCK_PUBLIC_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const WEBHOOK_URL = process.env.PAYPAL_MOCK_WEBHOOK_URL || '';
const WEBHOOK_DELAY_MS = Number(process.env.PAYPAL_MOCK_WEBHOOK_DELAY_MS || 1500);

const orders = new Map();
const byRequestId = new Map();
const events = [];

const id = (n = 17) => randomBytes(n).toString('base64').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, n);
const now = () => new Date().toISOString();

function send(res, status, body, headers = {}) {
  const isHtml = typeof body === 'string';
  res.writeHead(status, { 'Content-Type': isHtml ? 'text/html; charset=utf-8' : 'application/json', ...headers });
  res.end(isHtml ? body : JSON.stringify(body));
}

function paypalError(res, status, name, issue, message) {
  send(res, status, { name, message, debug_id: id(13).toLowerCase(), details: [{ issue, description: message }] });
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

function orderView(order) {
  const unit = { ...order.unit };
  if (order.capture) unit.payments = { captures: [order.capture] };
  return {
    id: order.id,
    status: order.status,
    intent: 'CAPTURE',
    create_time: order.createdAt,
    purchase_units: [unit],
    payer: order.status === 'CREATED' || order.status === 'PAYER_ACTION_REQUIRED'
      ? undefined
      : { payer_id: 'MOCKPAYER01', email_address: 'buyer@example.com', name: { given_name: 'Test', surname: 'Buyer' } },
    links: [
      { rel: 'self', href: `${PUBLIC_URL}/v2/checkout/orders/${order.id}`, method: 'GET' },
      ...(order.status === 'PAYER_ACTION_REQUIRED'
        ? [{ rel: 'payer-action', href: `${PUBLIC_URL}/checkoutnow?token=${order.id}`, method: 'GET' }]
        : []),
    ],
  };
}

async function deliverWebhook(eventType, resource, existing) {
  const event = existing ?? {
    id: `WH-${id(8)}-${id(17)}`,
    event_version: '1.0',
    create_time: now(),
    resource_type: eventType.startsWith('CHECKOUT.') ? 'checkout-order' : eventType.includes('REFUND') ? 'refund' : 'capture',
    event_type: eventType,
    summary: `Mock ${eventType}`,
    resource,
  };
  const entry = { eventId: event.id, eventType, sentAt: now(), status: null, response: null };
  events.push(entry);
  if (!WEBHOOK_URL) {
    entry.status = 'skipped (PAYPAL_MOCK_WEBHOOK_URL not set)';
    return { event, entry };
  }
  const transmissionId = randomUUID();
  try {
    const r = await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'paypal-auth-algo': 'SHA256withRSA',
        'paypal-cert-url': `${PUBLIC_URL}/certs/mock.pem`,
        'paypal-transmission-id': transmissionId,
        'paypal-transmission-sig': `mock-sig-${transmissionId}`,
        'paypal-transmission-time': now(),
      },
      body: JSON.stringify(event),
    });
    entry.status = r.status;
    entry.response = (await r.text()).slice(0, 300);
  } catch (err) {
    entry.status = `error: ${err.message}`;
  }
  console.log(`[paypal-mock] webhook ${eventType} ${event.id} -> ${entry.status}`);
  return { event, entry };
}

const sentEvents = new Map();
function later(eventType, resource) {
  setTimeout(async () => {
    const { event } = await deliverWebhook(eventType, resource);
    sentEvents.set(event.id, event);
  }, WEBHOOK_DELAY_MS);
}

function approvalPage(order) {
  const amount = order.unit.amount;
  const brand = order.brandName || 'Merchant';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>PayPal Checkout (mock)</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{font-family:Helvetica,Arial,sans-serif;background:#f5f7fa;margin:0;color:#2c2e2f}
header{background:#fff;border-bottom:1px solid #e5e7eb;padding:18px 28px;display:flex;align-items:center;gap:12px}
.logo{font-weight:800;font-style:italic;font-size:26px;color:#003087}.logo span{color:#009cde}
.badge{background:#fff4ce;color:#7a5b00;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700}
main{max-width:460px;margin:36px auto;background:#fff;border-radius:14px;box-shadow:0 2px 14px rgba(0,0,0,.08);padding:28px}
.row{display:flex;justify-content:space-between;margin:10px 0;font-size:15px}.muted{color:#6c7378}
.total{font-size:28px;font-weight:700;margin:6px 0 18px}
button{width:100%;border:0;border-radius:999px;padding:14px;font-size:17px;font-weight:700;cursor:pointer;margin-top:10px}
.pay{background:#0070ba;color:#fff}.decline{background:#fff;color:#b42318;border:1px solid #f1b5ae}
a.cancel{display:block;text-align:center;margin-top:16px;color:#0070ba;text-decoration:none}
</style></head><body>
<header><div class="logo">Pay<span>Pal</span></div><span class="badge">MOCK SANDBOX — no real money</span></header>
<main>
  <div class="muted">Pay ${escapeHtml(brand)}</div>
  <div class="total" data-testid="mock-total">${escapeHtml(amount.value)} ${escapeHtml(amount.currency_code)}</div>
  <div class="row"><span class="muted">Item</span><span>${escapeHtml(order.unit.items?.[0]?.name ?? order.unit.description ?? '')}</span></div>
  <div class="row"><span class="muted">Invoice</span><span>${escapeHtml(order.unit.invoice_id ?? '')}</span></div>
  <div class="row"><span class="muted">Paying as</span><span>buyer@example.com (PayPal balance)</span></div>
  <form method="post" action="/checkoutnow/approve?token=${order.id}"><button class="pay" data-testid="mock-pay-now">Pay Now</button></form>
  <form method="post" action="/checkoutnow/approve?token=${order.id}&decline=1"><button class="decline" data-testid="mock-pay-declined">Pay with a card that will be declined</button></form>
  <a class="cancel" data-testid="mock-cancel" href="${escapeHtml(order.cancelUrl)}">Cancel and return to ${escapeHtml(brand)}</a>
</main></body></html>`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, PUBLIC_URL);
  const path = url.pathname;
  try {
    if (req.method === 'POST' && path === '/v1/oauth2/token') {
      if (!req.headers.authorization?.startsWith('Basic ')) return paypalError(res, 401, 'invalid_client', 'invalid_client', 'Client Authentication failed');
      return send(res, 200, { access_token: `A21.mock.${id(24)}`, token_type: 'Bearer', expires_in: 32400, app_id: 'APP-MOCK' });
    }

    if (path.startsWith('/v1/') || path.startsWith('/v2/')) {
      if (!req.headers.authorization?.startsWith('Bearer A21.mock.')) return paypalError(res, 401, 'AUTHENTICATION_FAILURE', 'AUTHENTICATION_FAILURE', 'Authentication failed');
    }

    if (req.method === 'POST' && path === '/v2/checkout/orders') {
      const requestId = req.headers['paypal-request-id'];
      if (requestId && byRequestId.has(`order:${requestId}`)) return send(res, 200, orderView(orders.get(byRequestId.get(`order:${requestId}`))));
      const body = JSON.parse(await readBody(req));
      const unit = body.purchase_units?.[0];
      const ctx = body.payment_source?.paypal?.experience_context ?? {};
      if (!unit?.amount?.value || !ctx.return_url) return paypalError(res, 422, 'UNPROCESSABLE_ENTITY', 'MISSING_REQUIRED_PARAMETER', 'amount and return_url are required');
      const order = {
        id: id(17),
        status: 'PAYER_ACTION_REQUIRED',
        createdAt: now(),
        unit: { ...unit, payee: { merchant_id: 'MOCKMERCHANT', email_address: 'billing@omnigrouptech.com' } },
        returnUrl: ctx.return_url,
        cancelUrl: ctx.cancel_url,
        brandName: ctx.brand_name,
        captureRequestId: null,
        capture: null,
      };
      orders.set(order.id, order);
      if (requestId) byRequestId.set(`order:${requestId}`, order.id);
      console.log(`[paypal-mock] order ${order.id} ${unit.amount.value} ${unit.amount.currency_code} custom_id=${unit.custom_id}`);
      return send(res, 201, orderView(order));
    }

    const orderMatch = /^\/v2\/checkout\/orders\/([A-Z0-9]+)(\/capture)?$/.exec(path);
    if (orderMatch) {
      const order = orders.get(orderMatch[1]);
      if (!order) return paypalError(res, 404, 'RESOURCE_NOT_FOUND', 'INVALID_RESOURCE_ID', 'Specified resource ID does not exist.');
      if (req.method === 'GET' && !orderMatch[2]) return send(res, 200, orderView(order));
      if (req.method === 'POST' && orderMatch[2]) {
        const requestId = req.headers['paypal-request-id'] ?? null;
        if (order.status === 'COMPLETED') {
          if (requestId && requestId === order.captureRequestId) return send(res, 200, orderView(order));
          return paypalError(res, 422, 'UNPROCESSABLE_ENTITY', 'ORDER_ALREADY_CAPTURED', 'Order already captured.');
        }
        if (order.status !== 'APPROVED') return paypalError(res, 422, 'UNPROCESSABLE_ENTITY', 'ORDER_NOT_APPROVED', 'Payer has not yet approved the Order for payment.');
        if (order.decline) return paypalError(res, 422, 'UNPROCESSABLE_ENTITY', 'INSTRUMENT_DECLINED', 'The instrument presented was either declined by the processor or bank.');
        order.status = 'COMPLETED';
        order.captureRequestId = requestId;
        order.capture = {
          id: id(17),
          status: 'COMPLETED',
          amount: order.unit.amount,
          final_capture: true,
          custom_id: order.unit.custom_id,
          invoice_id: order.unit.invoice_id,
          seller_receivable_breakdown: { gross_amount: order.unit.amount },
          create_time: now(),
          update_time: now(),
          links: [{ rel: 'up', href: `${PUBLIC_URL}/v2/checkout/orders/${order.id}`, method: 'GET' }],
        };
        console.log(`[paypal-mock] captured ${order.id} -> ${order.capture.id}`);
        later('PAYMENT.CAPTURE.COMPLETED', {
          ...order.capture,
          supplementary_data: { related_ids: { order_id: order.id } },
        });
        return send(res, 201, orderView(order));
      }
    }

    if (req.method === 'POST' && path === '/v1/notifications/verify-webhook-signature') {
      const body = JSON.parse(await readBody(req));
      const ok = body.transmission_sig === `mock-sig-${body.transmission_id}` && Boolean(body.webhook_id) && Boolean(body.webhook_event?.id);
      return send(res, 200, { verification_status: ok ? 'SUCCESS' : 'FAILURE' });
    }

    if (req.method === 'GET' && path === '/checkoutnow') {
      const order = orders.get(url.searchParams.get('token') ?? '');
      if (!order) return send(res, 404, '<h1>Order not found</h1>');
      return send(res, 200, approvalPage(order));
    }

    if (req.method === 'POST' && path === '/checkoutnow/approve') {
      const order = orders.get(url.searchParams.get('token') ?? '');
      if (!order) return send(res, 404, '<h1>Order not found</h1>');
      if (order.status === 'PAYER_ACTION_REQUIRED') {
        order.status = 'APPROVED';
        order.decline = url.searchParams.get('decline') === '1';
        later('CHECKOUT.ORDER.APPROVED', orderView(order));
      }
      const back = new URL(order.returnUrl);
      back.searchParams.set('token', order.id);
      back.searchParams.set('PayerID', 'MOCKPAYER01');
      return send(res, 302, '', { Location: back.toString() });
    }

    const refundMatch = /^\/mock\/refund\/([A-Z0-9]+)$/.exec(path);
    if (req.method === 'POST' && refundMatch) {
      const order = [...orders.values()].find((o) => o.capture?.id === refundMatch[1]);
      if (!order) return send(res, 404, { error: 'capture not found' });
      const { event, entry } = await deliverWebhook('PAYMENT.CAPTURE.REFUNDED', {
        id: id(17),
        status: 'COMPLETED',
        amount: order.capture.amount,
        custom_id: order.unit.custom_id,
        create_time: now(),
        links: [{ rel: 'up', href: `${PUBLIC_URL}/v2/payments/captures/${order.capture.id}`, method: 'GET' }],
      });
      sentEvents.set(event.id, event);
      return send(res, 200, entry);
    }

    const replayMatch = /^\/mock\/webhook\/replay\/(.+)$/.exec(path);
    if (req.method === 'POST' && replayMatch) {
      const event = sentEvents.get(decodeURIComponent(replayMatch[1]));
      if (!event) return send(res, 404, { error: 'event not found' });
      const { entry } = await deliverWebhook(event.event_type, event.resource, event);
      return send(res, 200, entry);
    }

    if (req.method === 'GET' && path === '/mock/events') return send(res, 200, events);
    if (req.method === 'GET' && path === '/mock/orders') return send(res, 200, [...orders.values()].map(orderView));
    if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });

    return paypalError(res, 404, 'NOT_FOUND', 'NOT_FOUND', `No mock for ${req.method} ${path}`);
  } catch (err) {
    console.error('[paypal-mock] error', err);
    return paypalError(res, 500, 'INTERNAL_SERVER_ERROR', 'INTERNAL_SERVER_ERROR', String(err?.message ?? err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[paypal-mock] listening on ${PUBLIC_URL} (webhooks -> ${WEBHOOK_URL || 'disabled'})`);
});

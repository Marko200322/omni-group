import { BillingService } from '../../modules/billing/service/billing.service';
import * as db from '../../database/connection';

jest.mock('../../database/connection');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

describe('BillingService', () => {
  let service: BillingService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new BillingService();
  });

  describe('getPlans', () => {
    it('should return array of active plans', async () => {
      const fakePlans = [
        { id: '1', name: 'Starter', slug: 'starter', price_monthly: 9.99, is_active: true },
        { id: '2', name: 'Pro', slug: 'pro', price_monthly: 49.99, is_active: true },
      ];
      mockQuery.mockResolvedValue({ rows: fakePlans, rowCount: 2 } as any);

      const plans = await service.getPlans();

      expect(plans).toHaveLength(2);
      expect(plans[0].name).toBe('Starter');
      expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('is_active = true'));
    });
  });

  describe('getPlanBySlug', () => {
    it('should return plan when found', async () => {
      const fakePlan = { id: '1', name: 'Pro', slug: 'pro', price_monthly: 49.99 };
      mockQuery.mockResolvedValue({ rows: [fakePlan], rowCount: 1 } as any);

      const plan = await service.getPlanBySlug('pro');

      expect(plan.slug).toBe('pro');
      expect(plan.price_monthly).toBe(49.99);
    });

    it('should throw NotFoundError when plan not found', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as any);

      await expect(service.getPlanBySlug('nonexistent')).rejects.toThrow('Plan not found');
    });
  });

  describe('generateInvoiceNumber', () => {
    it('should generate correctly formatted invoice number', async () => {
      mockQuery.mockResolvedValue({ rows: [{ count: '5' }], rowCount: 1 } as any);

      const number = await service.generateInvoiceNumber();
      const year = new Date().getFullYear();
      const month = String(new Date().getMonth() + 1).padStart(2, '0');

      expect(number).toMatch(new RegExp(`^INV-${year}${month}-\\d{4}$`));
    });
  });

  describe('getPlanById', () => {
    it('returns plan', async () => {
      const plan = { id: 'p1', slug: 's', name: 'n', price_monthly: 1 } as any;
      mockQuery.mockResolvedValue({ rows: [plan], rowCount: 1 } as any);
      await expect(service.getPlanById('p1')).resolves.toEqual({
        ...plan,
        price_monthly: 1,
        price_yearly: 0,
      });
    });
    it('throws when missing', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as any);
      await expect(service.getPlanById('x')).rejects.toThrow('Plan not found');
    });
  });

  describe('getUserCurrentSubscription', () => {
    it('returns row or null', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ id: 's1' }], rowCount: 1 } as any);
      await expect(service.getUserCurrentSubscription('u1')).resolves.toEqual({ id: 's1' });
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as any);
      await expect(service.getUserCurrentSubscription('u1')).resolves.toBeNull();
    });
  });

  describe('getUserInvoices', () => {
    it('returns invoices and total', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ count: '2' }], rowCount: 1 } as any)
        .mockResolvedValueOnce({ rows: [{ id: 'i1' }], rowCount: 1 } as any);
      const r = await service.getUserInvoices('u1', 1, 10);
      expect(r.total).toBe(2);
      expect(r.invoices).toHaveLength(1);
    });

    it('uses default page and limit when omitted', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ count: '1' }], rowCount: 1 } as any)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as any);
      const r = await service.getUserInvoices('u1');
      expect(r.total).toBe(1);
      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining('LIMIT $2 OFFSET $3'),
        ['u1', 20, 0]
      );
    });

    it('lists payment-linked package invoices (not only subscription/stripe)', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ count: '1' }], rowCount: 1 } as any)
        .mockResolvedValueOnce({
          rows: [{ id: 'inv-pkg', payment_id: 'pay-1', subscription_id: null }],
          rowCount: 1,
        } as any);
      await service.getUserInvoices('u1', 1, 20);
      const countSql = String(mockQuery.mock.calls[0][0]);
      const listSql = String(mockQuery.mock.calls[1][0]);
      expect(countSql).toContain('payment_id IS NOT NULL');
      expect(listSql).toContain('payment_id IS NOT NULL');
    });

    it('clamps page below 1 and caps limit at 100', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ count: '0' }], rowCount: 1 } as any)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as any);
      await service.getUserInvoices('u1', 0, 500);
      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining('LIMIT $2 OFFSET $3'),
        ['u1', 100, 0]
      );
    });
  });

  describe('getInvoiceById', () => {
    it('returns invoice', async () => {
      const inv = { id: '1', user_id: 'u' } as any;
      mockQuery.mockResolvedValue({ rows: [inv], rowCount: 1 } as any);
      await expect(service.getInvoiceById('1', 'u')).resolves.toBe(inv);
    });
    it('throws when missing', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as any);
      await expect(service.getInvoiceById('1', 'u')).rejects.toThrow('Invoice not found');
    });
  });

  describe('checkPlanLimit', () => {
    it('returns false when no plan row', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as any);
      await expect(service.checkPlanLimit('u', 'any')).resolves.toBe(false);
    });
    it('returns true for unlimited (-1)', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ limits: { tasks_per_month: -1 } }],
        rowCount: 1,
      } as any);
      await expect(service.checkPlanLimit('u', 'tasks_per_month')).resolves.toBe(true);
    });
    it('returns false when limit not a number', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ limits: { tasks_per_month: 'x' } }],
        rowCount: 1,
      } as any);
      await expect(service.checkPlanLimit('u', 'tasks_per_month')).resolves.toBe(false);
    });
    it('compares tasks_per_month usage', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ limits: { tasks_per_month: 10 } }],
          rowCount: 1,
        } as any)
        .mockResolvedValueOnce({ rows: [{ count: '3' }], rowCount: 1 } as any);
      await expect(service.checkPlanLimit('u', 'tasks_per_month')).resolves.toBe(true);
    });
    it('returns false when tasks_per_month usage reaches limit', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ limits: { tasks_per_month: 10 } }],
          rowCount: 1,
        } as any)
        .mockResolvedValueOnce({ rows: [{ count: '10' }], rowCount: 1 } as any);
      await expect(service.checkPlanLimit('u', 'tasks_per_month')).resolves.toBe(false);
    });
    it('returns true for unknown limit key', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ limits: { other: 1 } }],
        rowCount: 1,
      } as any);
      await expect(service.checkPlanLimit('u', 'other')).resolves.toBe(true);
    });
  });

  describe('createInvoice', () => {
    const mockTransaction = db.transaction as jest.MockedFunction<typeof db.transaction>;

    function fakeTxClient(nextSeq: number) {
      const clientQuery = jest.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 1 };
        if (sql.includes('MAX(')) return { rows: [{ seq: nextSeq }], rowCount: 1 };
        return { rows: [{ id: 'inv1', invoice_number: params?.[0] }], rowCount: 1 };
      });
      mockTransaction.mockImplementation(async (cb: any) => cb({ query: clientQuery }));
      return clientQuery;
    }

    it('inserts and returns row', async () => {
      fakeTxClient(1);
      const row = await service.createInvoice({
        userId: 'u1',
        amount: 100,
        lineItems: [{ description: 'a', amount: 50, quantity: 2 }],
      });
      expect(row).toMatchObject({ id: 'inv1' });
    });

    it('allocates the number under an advisory lock from MAX, not COUNT, inside one transaction', async () => {
      const clientQuery = fakeTxClient(42);
      const row = await service.createInvoice({
        userId: 'u1',
        amount: 100,
        lineItems: [{ description: 'a', amount: 100, quantity: 1 }],
      });
      const year = new Date().getFullYear();
      const month = String(new Date().getMonth() + 1).padStart(2, '0');
      expect(row.invoice_number).toBe(`INV-${year}${month}-0042`);
      const sqls = clientQuery.mock.calls.map((c) => String(c[0]));
      expect(sqls[0]).toContain('pg_advisory_xact_lock');
      expect(clientQuery.mock.calls[0][1]).toEqual([`invoice_number:INV-${year}${month}`]);
      expect(sqls[1]).toContain('MAX(');
      expect(sqls[1]).not.toContain('COUNT(');
      expect(sqls[2]).toContain('INSERT INTO invoices');
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('rejects negative amount', async () => {
      await expect(
        service.createInvoice({
          userId: 'u1',
          amount: -1,
          lineItems: [{ description: 'x', amount: 1, quantity: 1 }],
        })
      ).rejects.toThrow('non-negative finite number');
    });

    it('rejects empty line items', async () => {
      await expect(
        service.createInvoice({
          userId: 'u1',
          amount: 0,
          lineItems: [],
        })
      ).rejects.toThrow('at least one line item');
    });

    it('rejects invalid line quantity', async () => {
      await expect(
        service.createInvoice({
          userId: 'u1',
          amount: 10,
          lineItems: [{ description: 'x', amount: 10, quantity: 0 }],
        })
      ).rejects.toThrow('positive integer');
    });
  });
});

import logger from '../../utils/logger';
import { AutomationModule } from '../../modules/automation/automation.module';
import * as db from '../../database/connection';
import * as queue from '../../queue/queue';

jest.mock('../../database/connection');
jest.mock('../../queue/queue', () => ({
  addJob: jest.fn().mockResolvedValue(undefined),
}));

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;
const mockAddJob = queue.addJob as jest.MockedFunction<typeof queue.addJob>;

describe('AutomationModule', () => {
  let setIntervalSpy: jest.SpyInstance;
  let intervalTick: (() => void | Promise<void>) | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockReset();
    intervalTick = undefined;
    setIntervalSpy = jest.spyOn(global, 'setInterval').mockImplementation(((fn: () => void) => {
      intervalTick = fn;
      return 0 as unknown as NodeJS.Timeout;
    }) as typeof setInterval);
  });

  afterEach(() => {
    setIntervalSpy.mockRestore();
  });

  function remockSetInterval(capture: (fn: () => void) => NodeJS.Timeout) {
    setIntervalSpy.mockRestore();
    setIntervalSpy = jest.spyOn(global, 'setInterval').mockImplementation(
      ((fn: () => void) => capture(fn)) as typeof setInterval
    );
  }

  it('initialize clears previous scheduler when interval handle is truthy', async () => {
    const clearSpy = jest.spyOn(global, 'clearInterval').mockImplementation(() => {});
    let tick: (() => void | Promise<void>) | undefined;
    let seq = 0;
    try {
      remockSetInterval((fn) => {
        tick = fn;
        seq += 1;
        return seq as unknown as NodeJS.Timeout;
      });

      const m = new AutomationModule();
      await m.initialize();
      const first = seq;
      await m.initialize();

      expect(clearSpy).toHaveBeenCalledWith(first as unknown as NodeJS.Timeout);
      expect(tick).toBeDefined();
    } finally {
      clearSpy.mockRestore();
      remockSetInterval((fn) => {
        intervalTick = fn;
        return 0 as unknown as NodeJS.Timeout;
      });
    }
  });

  it('shutdown clears scheduler interval and nulls handle', async () => {
    const clearSpy = jest.spyOn(global, 'clearInterval').mockImplementation(() => {});
    const handle = { tag: 't' } as unknown as NodeJS.Timeout;
    try {
      remockSetInterval((fn) => {
        intervalTick = fn;
        return handle;
      });

      const m = new AutomationModule();
      await m.initialize();
      await m.shutdown();

      expect(clearSpy).toHaveBeenCalledWith(handle);
      expect((m as unknown as { schedulerInterval: NodeJS.Timeout | null }).schedulerInterval).toBeNull();
    } finally {
      clearSpy.mockRestore();
      remockSetInterval((fn) => {
        intervalTick = fn;
        return 0 as unknown as NodeJS.Timeout;
      });
    }
  });

  it('initialize registers routes and schedules automation tick', async () => {
    const m = new AutomationModule();
    await m.initialize();
    expect(m.router).toBeDefined();
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60000);
    expect(intervalTick).toBeDefined();
  });

  it('scheduler enqueues pending automation_workflow tasks', async () => {
    const m = new AutomationModule();
    await m.initialize();

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'pend1', payload: { workflowId: 'wf-9' } }],
        rowCount: 1,
      } as never)
      .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

    (intervalTick as () => void)();
    await new Promise<void>((r) => setImmediate(r));

    expect(mockAddJob).toHaveBeenCalledWith(
      'automation',
      { taskId: 'pend1', workflowId: 'wf-9' },
      {}
    );
    expect(mockQuery.mock.calls[1][0]).toContain('queued');
  });

  it('scheduler logs when query fails', async () => {
    const m = new AutomationModule();
    await m.initialize();

    mockQuery.mockRejectedValueOnce(new Error('scheduler db'));

    (intervalTick as () => void)();
    await new Promise<void>((r) => setImmediate(r));

    expect(logger.error).toHaveBeenCalledWith(
      'Automation scheduler error',
      expect.objectContaining({ error: expect.any(Error) })
    );
  });

  it('executeWorkflow uses default context when second arg omitted', async () => {
    const m = new AutomationModule();
    await m.initialize();

    const run = (m as unknown as { executeWorkflow: (w: { steps: unknown[] }) => Promise<unknown> })
      .executeWorkflow;

    const out = (await run.call(m, {
      steps: [{ id: 'w0', type: 'wait', config: {} }],
    })) as Record<string, unknown>;

    expect(out.w0).toEqual({ waited: true, duration: undefined });
  });

  it('shutdown without initialize does not throw', async () => {
    const m = new AutomationModule();
    await expect(m.shutdown()).resolves.toBeUndefined();
  });

  it('executeWorkflow records non-Error step failures as string messages', async () => {
    const m = new AutomationModule();
    await m.initialize();

    mockQuery.mockRejectedValueOnce('not an Error object');

    const run = (m as unknown as { executeWorkflow: (w: { steps: unknown[] }) => Promise<unknown> })
      .executeWorkflow;

    const out = (await run.call(m, {
      steps: [{ id: 'n1', type: 'notify', config: { title: 't', message: 'm' } }],
    })) as Record<string, unknown>;

    expect(out.n1).toEqual({ error: 'not an Error object' });
    expect(logger.warn).toHaveBeenCalledWith(
      'Workflow step failed: n1',
      expect.objectContaining({ error: 'not an Error object' })
    );
  });

  describe('step hardening', () => {
    const run = async (steps: unknown[], context: Record<string, unknown> = { userId: 'owner-1' }) => {
      const m = new AutomationModule();
      await m.initialize();
      return (await m.executeWorkflow({ steps } as never, context)) as Record<string, Record<string, unknown>>;
    };

    it('send_email refuses recipients other than the client owner', async () => {
      mockQuery.mockResolvedValue({ rows: [{ email: 'Owner@Example.com', role: 'user' }], rowCount: 1 } as never);
      const out = await run([
        { id: 'e1', type: 'send_email', config: { to: 'victim@example.com', subject: 'Invoice overdue', body: 'pay' } },
      ]);
      expect(out.e1).toEqual({ sent: false, to: 'victim@example.com', error: 'recipient_not_allowed' });
      expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('FROM users WHERE id = $1'), ['owner-1']);
    });

    it('send_email to the owner address (or by an admin) passes the recipient check', async () => {
      mockQuery.mockResolvedValue({ rows: [{ email: 'owner@example.com', role: 'user' }], rowCount: 1 } as never);
      let out = await run([{ id: 'e1', type: 'send_email', config: { to: 'OWNER@example.com', subject: 's' } }]);
      expect(out.e1.error).toBeUndefined();

      mockQuery.mockResolvedValue({ rows: [{ email: 'ops@example.com', role: 'admin' }], rowCount: 1 } as never);
      out = await run([{ id: 'e1', type: 'send_email', config: { to: 'anyone@example.com', subject: 's' } }]);
      expect(out.e1.error).toBeUndefined();
    });

    it('send_email without a known owner is refused', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);
      const out = await run([{ id: 'e1', type: 'send_email', config: { to: 'x@example.com' } }], {});
      expect(out.e1).toMatchObject({ sent: false, error: 'recipient_not_allowed' });
    });

    it('http_request refuses loopback, private and metadata destinations', async () => {
      const out = await run([
        { id: 'h1', type: 'http_request', config: { url: 'http://127.0.0.1:3000/metrics' } },
        { id: 'h2', type: 'http_request', config: { url: 'http://169.254.169.254/latest/meta-data/' } },
        { id: 'h3', type: 'http_request', config: { url: 'http://localhost:1/' } },
      ]);
      expect(out.h1).toEqual({ error: 'Destination address is not allowed' });
      expect(out.h2).toEqual({ error: 'Destination address is not allowed' });
      expect(out.h3).toEqual({ error: 'Destination address is not allowed' });
    });
  });
});

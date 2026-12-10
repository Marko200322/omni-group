const processors: Array<(job: unknown) => Promise<unknown>> = [];

jest.mock('../../queue/queue', () => ({
  getQueue: jest.fn(() => ({
    process: (fn: (job: unknown) => Promise<unknown>) => {
      processors.push(fn);
    },
  })),
}));
jest.mock('../../queue/register-workers', () => ({ registerAuxiliaryQueueWorkers: jest.fn() }));
jest.mock('../../modules/tasks/execute-task-by-type', () => ({
  executeTaskByType: jest.fn().mockResolvedValue({ executed: true }),
}));

import { setupTasksWorker } from '../../modules/tasks/tasks.worker';
import { executeTaskByType } from '../../modules/tasks/execute-task-by-type';

describe('tasks worker', () => {
  const updateTaskStatus = jest.fn().mockResolvedValue(undefined);

  beforeAll(() => {
    setupTasksWorker({ updateTaskStatus } as never);
  });

  beforeEach(() => jest.clearAllMocks());

  it('returns client action items already in the queue to pending instead of completing them', async () => {
    await processors[0]({
      data: { taskId: 't-1', type: 'lead_gen_ops', payload: {} },
      attemptsMade: 0,
      opts: {},
    });

    expect(updateTaskStatus).toHaveBeenCalledTimes(1);
    expect(updateTaskStatus).toHaveBeenCalledWith('t-1', 'pending');
    expect(executeTaskByType).not.toHaveBeenCalled();
  });

  it('executes executable task types and marks them completed', async () => {
    await processors[0]({
      data: { taskId: 't-2', type: 'send_email', payload: { to: 'a@b.c' } },
      attemptsMade: 0,
      opts: {},
    });

    expect(updateTaskStatus).toHaveBeenNthCalledWith(1, 't-2', 'running');
    expect(updateTaskStatus).toHaveBeenNthCalledWith(2, 't-2', 'completed', { executed: true });
  });
});

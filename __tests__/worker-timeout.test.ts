import log from 'loglevel';
import { TFile, Vault } from 'obsidian';
import { FileLintManager } from '../src/rules-runner/file-lint-manager';
import { DEFAULT_SETTINGS, LinterSettings, WorkerTimeouts } from '../src/settings-data';
import { LinterWorker, RunLinterRulesOptions, WorkerMessage } from '../src/typings/worker';

const mockNotice = jest.fn();
jest.mock('obsidian', () => ({
  ...jest.requireActual<typeof import('../__mocks__/obsidian')>('../__mocks__/obsidian'),
  Notice: class {
    constructor(message: string) {
      mockNotice(message);
    }
  },
}));

class MockWorker implements LinterWorker {
  onmessage: LinterWorker['onmessage'] = null;
  terminated = false;
  received: RunLinterRulesOptions[] = [];

  postMessage(message: WorkerMessage['data']) {
    this.received.push(message.data);
  }

  terminate() {
    this.terminated = true;
  }

  get currentFile(): string | undefined {
    return this.received.at(-1)?.fileInfo.path;
  }

  /** Acts as if the worker is done with the last file it got. */
  async respond(error?: RunLinterRulesOptions['error']) {
    await this.onmessage({ data: { ...this.received.at(-1), skipFile: true, error } } as MessageEvent<RunLinterRulesOptions>);
    await wait(0);
  }
}

const mockWorkers: MockWorker[] = [];
jest.mock('../src/rules-runner/rules-runner.worker', () => ({
  __esModule: true,
  default: () => {
    const worker = new MockWorker();
    mockWorkers.push(worker);
    return worker;
  },
}));

const secondsInMilliseconds = 1000;
const minutesInMilliseconds = 60 * secondsInMilliseconds;

async function wait(milliseconds: number) {
  await jest.advanceTimersByTimeAsync(milliseconds);
}

function createManager(workerTimeout: WorkerTimeouts): { manager: FileLintManager, settings: LinterSettings } {
  const settings = { ...DEFAULT_SETTINGS, workerTimeout };
  const manager = new FileLintManager(1, 'en', settings, { read: () => Promise.resolve('text') } as unknown as Vault);

  return { manager, settings };
}

async function lintFiles(manager: FileLintManager, names: string[]) {
  const onFileLinted = jest.fn(() => Promise.resolve());
  const onComplete = jest.fn(() => Promise.resolve());
  const files = names.map((name) => ({ path: name, basename: name, stat: { ctime: 0, mtime: 0, size: 0 } }));
  manager.lintBatch(files as TFile[], 0, '', true, onFileLinted, onComplete);
  await wait(0);

  return { onFileLinted, onComplete };
}

describe('Worker timeout', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    Object.assign(window, { setTimeout, clearTimeout });
    jest.spyOn(log, 'error').mockImplementation(() => {});
    jest.spyOn(log, 'warn').mockImplementation(() => {});
    mockWorkers.length = 0;
    mockNotice.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('has no limit by default', async () => {
    const { manager } = createManager(DEFAULT_SETTINGS.workerTimeout);
    await lintFiles(manager, ['a.md']);

    expect(DEFAULT_SETTINGS.workerTimeout).toBe(WorkerTimeouts.None);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([
    [WorkerTimeouts.After30Seconds, 30 * secondsInMilliseconds],
    [WorkerTimeouts.After1Minute, minutesInMilliseconds],
    [WorkerTimeouts.After5Minutes, 5 * minutesInMilliseconds],
    [WorkerTimeouts.After15Minutes, 15 * minutesInMilliseconds],
    [WorkerTimeouts.After30Minutes, 30 * minutesInMilliseconds],
  ])('stops the worker after %s', async (timeout, milliseconds) => {
    const { manager } = createManager(timeout);
    await lintFiles(manager, ['a.md']);

    await wait(milliseconds - 1);
    expect(mockWorkers[0].terminated).toBe(false);

    await wait(1);
    expect(mockWorkers[0].terminated).toBe(true);
  });

  it('skips the file with a warning and lints the next file on a new worker', async () => {
    const { manager } = createManager(WorkerTimeouts.After30Seconds);
    const { onFileLinted, onComplete } = await lintFiles(manager, ['$& a.md', 'b.md']);

    await wait(30 * secondsInMilliseconds);
    expect(mockNotice).toHaveBeenCalledTimes(1);
    expect(mockNotice).toHaveBeenCalledWith('Linting skipped for \'$& a.md\': it took longer than the background worker timeout (30 seconds).');
    expect(onFileLinted).not.toHaveBeenCalled();
    expect(mockWorkers).toHaveLength(2);
    expect(mockWorkers[1].currentFile).toBe('b.md');

    await mockWorkers[1].respond();
    expect(onFileLinted).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(1, 1);
  });

  it('can lint a file again after it was skipped', async () => {
    const { manager } = createManager(WorkerTimeouts.After30Seconds);
    await lintFiles(manager, ['a.md']);
    await wait(30 * secondsInMilliseconds);

    const { onComplete } = await lintFiles(manager, ['a.md']);
    await mockWorkers[1].respond();

    expect(onComplete).toHaveBeenCalledWith(1, 0);
  });

  it.each([
    { name: 'finishes', error: undefined },
    { name: 'fails', error: { name: 'Error', message: 'failed', stack: undefined } },
  ])('gives each file the full time when the file before it $name', async ({ error }) => {
    const { manager } = createManager(WorkerTimeouts.After30Seconds);
    await lintFiles(manager, ['a.md', 'b.md']);

    await wait(20 * secondsInMilliseconds);
    await mockWorkers[0].respond(error);
    await wait(20 * secondsInMilliseconds);
    expect(mockWorkers[0].terminated).toBe(false);

    await wait(10 * secondsInMilliseconds);
    expect(mockWorkers[0].terminated).toBe(true);
  });

  it('uses a changed timeout for the next file and not the current one', async () => {
    const { manager, settings } = createManager(WorkerTimeouts.After30Seconds);
    await lintFiles(manager, ['a.md', 'b.md']);

    settings.workerTimeout = WorkerTimeouts.None;
    await wait(30 * secondsInMilliseconds);

    expect(mockWorkers[0].terminated).toBe(true);
    expect(mockWorkers[1].currentFile).toBe('b.md');
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(['terminateWorkers', 'restartWorkers'] as const)('does not time out a file after %s', async (method) => {
    const { manager } = createManager(WorkerTimeouts.After30Seconds);
    await lintFiles(manager, ['a.md']);

    manager[method]();

    expect(jest.getTimerCount()).toBe(0);
  });

  it('can lint other files after restarting while a file is being linted', async () => {
    const { manager } = createManager(WorkerTimeouts.None);
    await lintFiles(manager, ['a.md']);

    manager.restartWorkers();
    await lintFiles(manager, ['b.md']);

    expect(mockWorkers[1].currentFile).toBe('b.md');
  });
});

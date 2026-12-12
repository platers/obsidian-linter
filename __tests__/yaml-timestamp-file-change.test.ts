import moment from 'moment';
import { runYAMLTimestampByItself } from '../src/rules-runner/yaml-timestamp-by-itself';
import { handleLintError } from '../src/utils/error';
import { DEFAULT_SETTINGS } from '../src/settings-data';
import { RunLinterRulesOptions } from '../src/typings/worker';

// debounce runs the function at once, so the timer that updates the timestamps after a file change can be driven directly
jest.mock('obsidian', () => ({
  ...jest.requireActual<typeof import('../__mocks__/obsidian')>('../__mocks__/obsidian'),
  Plugin: class {},
  PluginSettingTab: class {},
  EditorSuggest: class {},
  ItemView: class {},
  MarkdownView: class {
    mode = 'source';
    getState() {
      return { mode: this.mode };
    }
  },
  debounce: (fn: (...args: unknown[]) => unknown) => fn,
}));

jest.mock('../src/rules-runner/yaml-timestamp-by-itself', () => ({
  runYAMLTimestampByItself: jest.fn(),
}));

jest.mock('../src/utils/error', () => ({
  handleLintError: jest.fn(),
}));

import { MarkdownView } from 'obsidian';
import LinterPlugin from '../src/main';

type ProcessFn = (data: string) => string;

type FileChangeInfo = { originalText: string, isRunning: boolean, markdownInfo?: unknown };

// the private members of LinterPlugin this test sets or calls
type PluginUnderTest = {
  createDebouncedFileUpdate(): (file: unknown, editor: unknown) => Promise<void>,
  updateEditor: (...args: unknown[]) => unknown,
  activeFileChangeDebouncer: Map<string, FileChangeInfo>,
  [member: string]: unknown,
};

const lintMock = runYAMLTimestampByItself as jest.MockedFunction<typeof runYAMLTimestampByItself>;
const handleLintErrorMock = handleLintError as jest.MockedFunction<typeof handleLintError>;

function markdownView(mode: string): unknown {
  const view = new MarkdownView(null) as unknown as { mode: string };
  view.mode = mode;
  return view;
}

function setUpPlugin(cachedText: string, editorText: string, originalText = 'text when the timer started', markdownInfo: unknown = markdownView('source')) {
  const plugin = Object.create(LinterPlugin.prototype) as PluginUnderTest;
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as typeof DEFAULT_SETTINGS;
  settings.ruleConfigs['yaml-timestamp'] = { 'update-on-file-contents-updated': 'after 5 seconds' };
  plugin.settings = settings;
  plugin.momentLocale = 'en';
  plugin.updateEditor = jest.fn();

  const file = { path: 'note.md', basename: 'note', stat: { ctime: moment().valueOf(), mtime: moment().valueOf() } };
  const processCalls: ProcessFn[] = [];
  plugin.app = {
    vault: {
      cachedRead: async () => cachedText,
      process: async (_file: unknown, fn: ProcessFn) => {
        processCalls.push(fn);
      },
    },
  };
  plugin.activeFileChangeDebouncer = new Map([[file.path, { originalText: originalText, isRunning: false, markdownInfo: markdownInfo }]]);

  const editor = { getValue: () => editorText };
  return { plugin, file, editor, processCalls };
}

describe('yaml-timestamp update after a file change', () => {
  beforeEach(() => {
    lintMock.mockReset();
    lintMock.mockImplementation((options: RunLinterRulesOptions) => `linted(${options.oldText})`);
    handleLintErrorMock.mockReset();
  });

  it('lints the text vault.process hands it, not the earlier cached read, when the editor does not hold the whole file', async () => {
    const { plugin, file, editor, processCalls } = setUpPlugin('stale cached text', 'editor text');

    await plugin.createDebouncedFileUpdate()(file, editor);

    expect(processCalls).toHaveLength(1);
    expect(processCalls[0]('current text on disk')).toBe('linted(current text on disk)');
  });

  it('lints the text vault.process hands it when the note is shown in reading mode', async () => {
    const { plugin, file, editor, processCalls } = setUpPlugin('editor text', 'editor text', 'text when the timer started', markdownView('preview'));

    await plugin.createDebouncedFileUpdate()(file, editor);

    expect(plugin.updateEditor).not.toHaveBeenCalled();
    expect(processCalls).toHaveLength(1);
    expect(processCalls[0]('current text on disk')).toBe('linted(current text on disk)');
  });

  it('leaves a file alone that is empty when vault.process reads it', async () => {
    const { plugin, file, editor, processCalls } = setUpPlugin('stale cached text', 'editor text');

    await plugin.createDebouncedFileUpdate()(file, editor);

    expect(processCalls).toHaveLength(1);
    expect(processCalls[0]('')).toBe('');
    expect(processCalls[0](' \n\t\n')).toBe(' \n\t\n');
    expect(lintMock).not.toHaveBeenCalled();
  });

  it('writes nothing new when the file vault.process reads is back to the text it had when the timer started', async () => {
    const { plugin, file, editor, processCalls } = setUpPlugin('stale cached text', 'editor text', 'original text');

    await plugin.createDebouncedFileUpdate()(file, editor);

    expect(processCalls).toHaveLength(1);
    expect(processCalls[0]('original text')).toBe('original text');
    expect(lintMock).not.toHaveBeenCalled();
  });

  it('does not add frontmatter to an empty note shown in the editor', async () => {
    const { plugin, file, editor, processCalls } = setUpPlugin('', '');

    await plugin.createDebouncedFileUpdate()(file, editor);

    expect(lintMock).not.toHaveBeenCalled();
    expect(plugin.updateEditor).not.toHaveBeenCalled();
    expect(processCalls).toHaveLength(0);
  });

  it('clears the file\'s timer entry when the rule throws, so the timer can run again', async () => {
    lintMock.mockImplementation(() => {
      throw new Error('invalid date');
    });
    const { plugin, file, editor } = setUpPlugin('changed text', 'changed text');
    const info = plugin.activeFileChangeDebouncer.get(file.path);

    await plugin.createDebouncedFileUpdate()(file, editor);

    expect(handleLintErrorMock).toHaveBeenCalled();
    expect(plugin.activeFileChangeDebouncer.has(file.path)).toBe(false);
    expect(info.isRunning).toBe(false);
  });

  it('clears the file\'s timer entry when vault.process rejects, so the timer can run again', async () => {
    const { plugin, file, editor } = setUpPlugin('stale cached text', 'editor text');
    (plugin.app as { vault: { process: () => Promise<void> } }).vault.process = () => Promise.reject(new Error('file was renamed'));
    const info = plugin.activeFileChangeDebouncer.get(file.path);

    await expect(plugin.createDebouncedFileUpdate()(file, editor)).rejects.toThrow('file was renamed');

    expect(plugin.activeFileChangeDebouncer.has(file.path)).toBe(false);
    expect(info.isRunning).toBe(false);
  });
});

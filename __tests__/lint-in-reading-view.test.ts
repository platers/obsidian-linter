import { DEFAULT_SETTINGS } from '../src/settings-data';

jest.mock('obsidian', () => ({
  ...jest.requireActual<typeof import('../__mocks__/obsidian')>('../__mocks__/obsidian'),
  Plugin: class {},
  PluginSettingTab: class {},
  EditorSuggest: class {},
  ItemView: class {},
  MarkdownView: class {},
}));

import LinterPlugin from '../src/main';

type LintCallback = (runOptions: { skipFile: boolean, oldText: string, newText: string }) => Promise<void>;

// the private members of LinterPlugin this test sets or calls
type PluginUnderTest = {
  runLinterEditor(editor: unknown): Promise<void>,
  applyEditorTextChange: jest.Mock,
  [member: string]: unknown,
};

function setUpPlugin(mode: string, modeWhenLintIsDone = mode) {
  const plugin = Object.create(LinterPlugin.prototype) as PluginUnderTest;
  plugin.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as typeof DEFAULT_SETTINGS;
  plugin.applyEditorTextChange = jest.fn();
  plugin.displayChangedMessage = jest.fn();
  plugin.fileLintFiles = new Set();

  const file = { path: 'note.md' };
  const editor = { getValue: () => 'text' };
  const view = { editor: editor, getMode: () => mode };
  const modify = jest.fn(async () => {});
  plugin.app = {
    workspace: { getActiveFile: () => file, getActiveViewOfType: () => view },
    vault: { read: async () => 'text', modify: modify },
  };

  let lintDone: Promise<void>;
  plugin.lintFileManager = {
    lintFile: (_request: unknown, callback: LintCallback) => {
      mode = modeWhenLintIsDone;
      lintDone = callback({ skipFile: false, oldText: 'text', newText: 'linted text' });
    },
  };

  const lint = async () => {
    await plugin.runLinterEditor(editor);
    await lintDone;
  };

  return { plugin, file, modify, lint };
}

describe('linting the active note', () => {
  it('updates the file when the note is in Reading view, since the editor\'s text does not get saved there', async () => {
    const { plugin, file, modify, lint } = setUpPlugin('preview');

    await lint();

    expect(modify).toHaveBeenCalledWith(file, 'linted text');
    expect(plugin.applyEditorTextChange).not.toHaveBeenCalled();
  });

  it('updates the file when the note is switched to Reading view while the lint runs', async () => {
    const { plugin, file, modify, lint } = setUpPlugin('source', 'preview');

    await lint();

    expect(modify).toHaveBeenCalledWith(file, 'linted text');
    expect(plugin.applyEditorTextChange).not.toHaveBeenCalled();
  });

  it('updates the editor when the note is in an editing view', async () => {
    const { plugin, modify, lint } = setUpPlugin('source');

    await lint();

    expect(plugin.applyEditorTextChange).toHaveBeenCalledTimes(1);
    expect(modify).not.toHaveBeenCalled();
  });
});

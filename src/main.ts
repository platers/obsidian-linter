import { App, Editor, EventRef, MarkdownView, Menu, Notice, Plugin, TAbstractFile, TFile, TFolder, WorkspaceLeaf, View, addIcon, htmlToMarkdown, EditorSelection, EditorChange, normalizePath, MarkdownFileInfo, debounce, Debouncer, getLanguage, TExternalFile } from 'obsidian';
import { RuleType, ruleTypeToRules, rules, sortRules } from './rules';
import DiffMatchPatch from 'diff-match-patch';
import dedent from 'ts-dedent';
import { parseCustomReplacements, stripCr } from './utils/strings';
import { diffToEditorChanges } from './utils/editor-changes';
import { logInfo, logDebug, setLogLevel, logWarn, setCollectLogs, clearLogs, convertNumberToLogLevel } from './utils/logger';
import { moment } from 'obsidian';
import './rules-registry';
import { iconInfo } from './ui/icons';
import { LintConfirmationModal } from './ui/modals/lint-confirmation-modal';
import { SettingTab } from './ui/settings';
import { escapeRegExp, urlRegex, wordSplitterRegex } from './utils/regex';
import { getTextInLanguage, LanguageStringKey, setLanguage } from './lang/helpers';
import { RuleAliasSuggest } from './cm6/rule-alias-suggester';
import { AfterFileChangeLintTimes, clampBackgroundWorkerCount, DEFAULT_SETTINGS, LinterSettings, moveDefaultArrayStyleToCommonStyles } from './settings-data';
import AsyncLock from 'async-lock';
import { warn } from 'loglevel';
import { CustomAutoCorrectContent } from './settings-data';
import { downloadMisspellings, readInMisspellingsFile } from './utils/auto-correct-misspellings';
import { DiffPreviewView, diffPreviewViewType } from './ui/views/diff-preview-view';
// @ts-ignore because it does not have the expected default export, but it does not need one
// import MyWorker from './rules-runner/rules-runner.worker';
// import {LinterWorker, WorkerArgs, WorkerResponseMessage} from './typings/worker';
import { FileLintManager } from './rules-runner/file-lint-manager';
import { RunLinterRulesOptions } from './typings/worker';
import { runCustomCommands, runPasteLint, createRunLinterRulesOptions } from './rules-runner/rules-runner';
import { runYAMLTimestampByItself } from './rules-runner/yaml-timestamp-by-itself';
import { handleLintError } from './utils/error';
import { ArrayFormats, moveOldLinterKeysIntoLinterNamespace } from './utils/yaml';

// https://github.com/liamcain/obsidian-calendar-ui/blob/03ceecbf6d88ef260dadf223ee5e483d98d24ffc/src/localization.ts#L20-L43
const langToMomentLocale = {
  'en': 'en-gb',
  'zh': 'zh-cn',
  'zh-TW': 'zh-tw',
  'ru': 'ru',
  'ko': 'ko',
  'it': 'it',
  'id': 'id',
  'ro': 'ro',
  'pt-BR': 'pt-br',
  'cz': 'cs',
  'da': 'da',
  'de': 'de',
  'es': 'es',
  'fr': 'fr',
  'no': 'nn',
  'pl': 'pl',
  'pt': 'pt',
  'tr': 'tr',
  'hi': 'hi',
  'nl': 'nl',
  'ar': 'ar',
  'ja': 'ja',
};

const userClickTimeout = 0;
const previewLintFileCommandId = 'preview-lint-file';

type FileChangeUpdateInfo = {
  debounceFn: Debouncer<[TFile, Editor], Promise<void>>,
  isRunning: boolean
  originalText: string
  markdownInfo: MarkdownView | MarkdownFileInfo
}

export default class LinterPlugin extends Plugin {
  settings: LinterSettings;
  settingsTab: SettingTab;
  private eventRefs: EventRef[] = [];
  private momentLocale: string;
  private isEnabled: boolean = true;
  private lastActiveFile: TFile;
  private overridePaste: boolean = false;
  private hasCustomCommands: boolean = false;
  private customCommandsLock = new AsyncLock();
  private originalSaveCallback?: (checking: boolean) => boolean | void = null;
  // The amount of files you can use editor lint on at once is pretty small, so we will use an array
  private editorLintFiles: TFile[] = [];
  // The amount of files that can be linted as a file can be quite large, so we will want to use a set to make
  // search and other operations faster
  private fileLintFiles: Set<TFile> = new Set();
  private customCommandsCallback: (file: TFile) => Promise<void> = null;
  private activeFileChangeDebouncer: Map<string, FileChangeUpdateInfo> = new Map();
  private defaultAutoCorrectMisspellings: Map<string, string> = new Map();
  private hasLoadedMisspellingFiles = false;
  private diffPreviewCommandsRegistered = false;
  private saveSettingsDebounce = debounce(async (settings: LinterSettings) => {
    await this.saveData(settings);
  }, 5000);
  private lintFileManager: FileLintManager = undefined;

  async onload() {
    sortRules();

    setLanguage(getLanguage());
    logInfo(getTextInLanguage('logs.plugin-load'));

    this.isEnabled = true;

    for (const key in iconInfo) {
      const svg = iconInfo[key];
      addIcon(svg.id, svg.source);
    }

    await this.loadSettings();

    this.settings.backgroundWorkerCount = clampBackgroundWorkerCount(this.settings.backgroundWorkerCount);
    this.lintFileManager = new FileLintManager(this.settings.backgroundWorkerCount, this.momentLocale, this.settings, this.app.vault);

    this.addCommands();
    this.registerView(diffPreviewViewType, (leaf) => new DiffPreviewView(leaf));
    this.updateDiffPreviewViewStatus();

    this.registerEventsAndSaveCallback();

    this.registerEditorSuggest(new RuleAliasSuggest(this));

    if (!this.settings.textAreaSettingsConvertedToListItemSettings) {
      if (await this.moveTextAreaSettingsToListItemSettings()) {
        await this.saveSettings();
      }
    }

    // settings that still use the setting names as keys get migrated once the layout is ready
    if (this.settings.settingsConvertedToConfigKeyValues && !this.settings.defaultArrayStyleMovedToCommonStyles) {
      await this.moveDefaultArrayStyleToCommonStyles();
    }

    this.settingsTab = new SettingTab(this.app, this);
    this.addSettingTab(this.settingsTab);
  }

  onunload(): void {
    logInfo(getTextInLanguage('logs.plugin-unload'));
    this.isEnabled = false;

    for (const eventRef of this.eventRefs) {
      this.app.workspace.offref(eventRef);
    }

    const saveCommandDefinition = this.app.commands?.commands?.[
      'editor:save-file'
    ];
    if (saveCommandDefinition && saveCommandDefinition.checkCallback && this.originalSaveCallback) {
      saveCommandDefinition.checkCallback = this.originalSaveCallback;
    }

    this.lintFileManager.terminateWorkers();
  }

  async loadSettings() {
    const data = await this.loadData() as object;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
    if (typeof this.settings.suppressMessageWhenNoChange !== 'boolean') {
      this.settings.suppressMessageWhenNoChange = false;
    }
    if (typeof this.settings.enableDiffPreviewView !== 'boolean') {
      this.settings.enableDiffPreviewView = true;
    }
    if (typeof this.settings.logLevel === 'number') {
      this.settings.logLevel = convertNumberToLogLevel(this.settings.logLevel);
    }

    setLogLevel(this.settings.logLevel);
    await this.setOrUpdateMomentInstance();

    this.updatePasteOverrideStatus();
    this.updateHasCustomCommandStatus();
  }

  updateDiffPreviewViewStatus() {
    if (this.settings.enableDiffPreviewView) {
      this.registerDiffPreviewCommands();
      return;
    }

    this.removeDiffPreviewCommands();
    this.app.workspace.detachLeavesOfType(diffPreviewViewType);
  }

  async saveSettings() {
    if (!this.hasLoadedMisspellingFiles) {
      await this.loadAutoCorrectFiles(false);
    }

    void this.saveSettingsDebounce(this.settings);

    this.updatePasteOverrideStatus();
    this.updateHasCustomCommandStatus();
    this.updateDiffPreviewViewStatus();
  }

  addCommands() {
    this.addCommand({
      id: 'lint-file',
      name: getTextInLanguage('commands.lint-file.name'),
      editorCheckCallback: (checking, editor, ctx) => {
        if (checking) {
          return this.isMarkdownFile(ctx.file) && editor.cm != null;
        }

        void this.runLinterEditor(editor);
      },
      icon: iconInfo.file.id,
    });

    this.addCommand({
      id: 'lint-file-unless-ignored',
      name: getTextInLanguage('commands.lint-file-unless-ignored.name'),
      editorCheckCallback: (checking, editor, ctx) => {
        if (checking) {
          return this.isMarkdownFile(ctx.file);
        }

        if (!this.shouldIgnoreFile(ctx.file) && editor.cm) {
          void this.runLinterEditor(editor);
        }
      },
      icon: iconInfo.file.id,
    });

    this.addCommand({
      id: 'lint-all-files',
      name: getTextInLanguage('commands.lint-all-files.name'),
      icon: iconInfo.vault.id,
      callback: () => {
        if (this.settings.suppressLintAllFilesConfirmationModal) {
          void this.runLinterAllFiles(this.app);
          return;
        }

        const startMessage = getTextInLanguage('commands.lint-all-files.start-message');
        const submitBtnText = getTextInLanguage('commands.lint-all-files.submit-button-text');
        const submitBtnNoticeText = getTextInLanguage('commands.lint-all-files.submit-button-notice-text');
        new LintConfirmationModal(this.app, startMessage, submitBtnText, submitBtnNoticeText, () => {
          return this.runLinterAllFiles(this.app);
        }, this.settings.lintCommands && this.settings.lintCommands.length > 0, async () => {
          this.settings.suppressLintAllFilesConfirmationModal = true;
          await this.saveSettings();
        }).open();
      },
    });

    this.addCommand({
      id: 'migrate-old-frontmatter-keys',
      name: getTextInLanguage('commands.migrate-old-frontmatter-keys.name'),
      icon: iconInfo.vault.id,
      callback: () => {
        const startMessage = getTextInLanguage('commands.migrate-old-frontmatter-keys.start-message');
        const submitBtnText = getTextInLanguage('commands.migrate-old-frontmatter-keys.submit-button-text');
        const submitBtnNoticeText = getTextInLanguage('commands.migrate-old-frontmatter-keys.submit-button-notice-text');
        new LintConfirmationModal(this.app, startMessage, submitBtnText, submitBtnNoticeText, () => {
          return this.migrateOldFrontmatterKeysInAllFiles();
        }).open();
      },
    });

    this.addCommand({
      id: 'lint-all-files-in-folder',
      name: getTextInLanguage('commands.lint-all-files-in-folder.name'),
      icon: iconInfo.folder.id,
      editorCheckCallback: (checking: boolean, _, ctx) => {
        if (checking) {
          if (ctx && ctx.file && ctx.file instanceof TFile && ctx.file.parent) {
            return !ctx.file.parent.isRoot();
          }

          return false;
        }

        this.createFolderLintModal(ctx.file.parent);
      },
    });

    this.addCommand({
      id: 'paste-as-plain-text',
      name: getTextInLanguage('commands.paste-as-plain-text.name'),
      editorCheckCallback: (checking, editor) => {
        if (checking) {
          return this.overridePaste;
        }

        void this.pasteAsPlainText(editor);
      },
    });

    this.addCommand({
      id: 'ignore-folder',
      name: getTextInLanguage('commands.ignore-folder.name'),
      icon: iconInfo.ignoreFolder.id,
      editorCheckCallback: (checking: boolean, _, ctx) => {
        if (checking) {
          if (ctx && ctx.file && ctx.file instanceof TFile && ctx.file.parent) {
            return !ctx.file.parent.isRoot() && !this.settings.foldersToIgnore.includes(ctx.file.parent.path);
          }

          return false;
        }

        void this.addFolderToIgnoreList(ctx.file.parent);
      },
    });

    this.addCommand({
      id: 'ignore-file',
      name: getTextInLanguage('commands.ignore-file.name'),
      editorCheckCallback: (checking, _, ctx) => {
        if (checking && ctx.file) {
          return this.isMarkdownFile(ctx.file) && !this.shouldIgnoreFile(ctx.file);
        }

        void this.addFileToIgnoreList(ctx.file);
      },
      icon: iconInfo.ignoreFile.id,
    });

    this.addCommand({
      id: 'restart-background-workers',
      name: getTextInLanguage('commands.restart-background-workers.name'),
      callback: () => {
        this.applyBackgroundWorkerCount();
      }
    });

    this.registerDiffPreviewCommands();
  }

  registerDiffPreviewCommands() {
    if (this.diffPreviewCommandsRegistered || !this.settings.enableDiffPreviewView) {
      return;
    }

    this.addCommand({
      id: previewLintFileCommandId,
      name: getTextInLanguage('commands.preview-lint-file.name'),
      editorCheckCallback: (checking, editor, ctx) => {
        if (checking) {
          return this.isMarkdownFile(ctx.file) && editor.cm != null;
        }

        void this.previewLinterEditor(editor);
      },
      icon: iconInfo.file.id,
    });

    this.diffPreviewCommandsRegistered = true;
  }

  removeDiffPreviewCommands() {
    if (!this.diffPreviewCommandsRegistered) {
      return;
    }

    this.removeCommand(previewLintFileCommandId);
    this.diffPreviewCommandsRegistered = false;
  }

  registerEventsAndSaveCallback() {
    let eventRef = this.app.workspace.on('editor-paste', async (clipboardEv: ClipboardEvent, editor: Editor) => {
      // do not paste if another handler has already handled pasting text as that would likely cause a
      // double pasting of the clipboard contents
      // also skip if no paste rules are enabled
      if (clipboardEv.defaultPrevented || !this.overridePaste) {
        return;
      }

      await this.modifyPasteEvent(clipboardEv, editor);
    });
    this.registerEvent(eventRef);
    this.eventRefs.push(eventRef);

    eventRef = this.app.workspace.on('file-menu', (menu, file, source) => this.onMenuOpenCallback(menu, file, source));
    this.registerEvent(eventRef);
    this.eventRefs.push(eventRef);

    this.lastActiveFile = this.app.workspace.getActiveFile();
    eventRef = this.app.workspace.on('active-leaf-change', (leaf) => this.onActiveLeafChange(leaf));
    this.registerEvent(eventRef);
    this.eventRefs.push(eventRef);

    eventRef = this.app.metadataCache.on('changed', (file: TFile) => this.onMetadataCacheUpdatedCallback(file));
    this.registerEvent(eventRef);
    this.eventRefs.push(eventRef);

    eventRef = this.app.workspace.on('editor-change', async (editor: Editor, info: MarkdownView | MarkdownFileInfo) => {
      const currentValue = this.settings.ruleConfigs['yaml-timestamp'] != undefined ? this.settings.ruleConfigs['yaml-timestamp']['update-on-file-contents-updated'] as AfterFileChangeLintTimes | undefined ?? AfterFileChangeLintTimes.Never : AfterFileChangeLintTimes.Never;

      if (currentValue == AfterFileChangeLintTimes.Never) {
        return;
      }

      if (this.shouldIgnoreFile(info.file) || !this.isMarkdownFile(info.file) || !editor.cm) {
        return;
      }

      if (this.activeFileChangeDebouncer.has(info.file.path)) {
        const activeFileChangeInfo = this.activeFileChangeDebouncer.get(info.file.path);
        if (!activeFileChangeInfo.isRunning) {
          this.activeFileChangeDebouncer.get(info.file.path).debounceFn(info.file, editor);
        }
      } else {
        const activeFileDebounceInfo = {
          debounceFn: this.createDebouncedFileUpdate(),
          isRunning: false,
          // we set this value as empty initially due to an issue where the await time to
          // read the file from the cache in some instances can allow another editor-change
          // to check if the same file we already intend to add is in the map before we set
          // the value in the map
          originalText: '',
          markdownInfo: info,
        };
        this.activeFileChangeDebouncer.set(info.file.path, activeFileDebounceInfo);
        // do not use editor because it already has the change, so if the user removes all changes
        // it would still make an update. We do this here due to a race condition in some situations.
        activeFileDebounceInfo.originalText = await this.app.vault.cachedRead(info.file);
        activeFileDebounceInfo.debounceFn(info.file, editor);
      }
    });
    this.registerEvent(eventRef);
    this.eventRefs.push(eventRef);

    this.app.workspace.onLayoutReady(async () => {
      await this.makeSureSettingsFilledInAndCleanupSettings();
      await this.loadAutoCorrectFiles(true);
    });

    // Source for save setting
    // https://github.com/hipstersmoothie/obsidian-plugin-prettier/blob/main/src/main.ts
    const saveCommandDefinition = this.app.commands?.commands?.[
      'editor:save-file'
    ];

    this.originalSaveCallback = saveCommandDefinition?.checkCallback?.bind(saveCommandDefinition);

    if (typeof this.originalSaveCallback === 'function') {
      saveCommandDefinition.checkCallback = (checking: boolean) => {
        if (checking) {
          return this.originalSaveCallback(checking);
        } else {
          this.originalSaveCallback(checking);
          if (this.settings.lintOnSave && this.isEnabled) {
            const editor = this.getEditor();
            if (editor) {
              const file = this.app.workspace.getActiveFile();
              if (!this.shouldIgnoreFile(file) && this.isMarkdownFile(file) && editor.cm) {
                void this.runLinterEditor(editor);
              }
            }
          }
        }
      };
    }

    // defines the vim command for saving a file and lets the linter run on save for it
    // accounts for https://github.com/platers/obsidian-linter/issues/19
    window.CodeMirrorAdapter.commands.save = () => {
      this.app.commands.executeCommandById('editor:save-file');
    };
  }

  async onMetadataCacheUpdatedCallback(file: TFile) {
    if (this.editorLintFiles.includes(file)) {
      this.editorLintFiles.remove(file);

      void this.runCustomCommands(file);
    } else if (this.fileLintFiles.has(file)) {
      this.fileLintFiles.delete(file);

      void this.runCustomCommandsInSidebar(file);
    }
  }

  async loadAutoCorrectFiles(isOnload: boolean) {
    const customAutoCorrectSettings = this.settings.ruleConfigs['auto-correct-common-misspellings'];
    if (!customAutoCorrectSettings || !customAutoCorrectSettings.enabled) {
      return;
    }

    await downloadMisspellings(this, async (message: string) => {
      if (isOnload) {
        message = 'Obsidian Linter:\n' + message;
      }

      new Notice(message);

      this.settings.ruleConfigs['auto-correct-common-misspellings'].enabled = false;
      await this.saveSettings();
    });

    if (!this.settings.ruleConfigs['auto-correct-common-misspellings'].enabled) {
      return;
    }

    this.defaultAutoCorrectMisspellings = parseCustomReplacements(stripCr(await readInMisspellingsFile(this)));

    this.lintFileManager.setDefaultMisspellings(this.defaultAutoCorrectMisspellings);

    // load custom-auto-correct replacements if they exist
    for (const replacementFileInfo of (this.settings.ruleConfigs['auto-correct-common-misspellings'] as { [k: string]: CustomAutoCorrectContent[] })['extra-auto-correct-files'] ?? [] as CustomAutoCorrectContent[]) {
      if (replacementFileInfo.filePath != '') {
        const file = this.app.vault.getFileByPath(normalizePath(replacementFileInfo.filePath));
        if (file) {
          replacementFileInfo.customReplacements = parseCustomReplacements(stripCr(await this.app.vault.cachedRead(file)));
        }
      }
    }

    this.hasLoadedMisspellingFiles = true;
  }

  onMenuOpenCallback(menu: Menu, file: TAbstractFile, _source: string) {
    if (file instanceof TFile && this.isMarkdownFile(file)) {
      if (!this.shouldIgnoreFile(file)) {
        menu.addItem((item) => {
          item.setIcon(iconInfo.file.id)
            .setTitle(getTextInLanguage('commands.lint-file-pop-up-menu-text.name'))
            .onClick(() => {
              const activeFile = this.app.workspace.getActiveFile();
              const editor = this.getEditor();
              if (activeFile === file && editor && editor.cm) {
                void this.runLinterEditor(editor);
              } else {
                void this.runLinterFile(file, getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'', false);
              }
            });
        });

        menu.addItem((item) => {
          item.setIcon(iconInfo.ignoreFile.id)
            .setTitle(getTextInLanguage('commands.ignore-file-pop-up-menu-text.name'))
            .onClick(() => {
              void this.addFileToIgnoreList(file);
            });
        });
      }
    } else if (file instanceof TFolder) {
      if (!this.settings.foldersToIgnore.includes(file.path)) {
        menu.addItem((item) => {
          item.setTitle(getTextInLanguage('commands.lint-folder-pop-up-menu-text.name'))
            .setIcon(iconInfo.folder.id)
            .onClick(() => this.createFolderLintModal(file));
        });

        menu.addItem((item) => {
          item.setTitle(getTextInLanguage('commands.ignore-folder-pop-up-menu-text.name'))
            .setIcon(iconInfo.ignoreFolder.id)
            .onClick(() => void this.addFolderToIgnoreList(file));
        });
      }
    }
  }

  async onActiveLeafChange(leaf: WorkspaceLeaf | null) {
    if (!this.isEnabled) {
      return;
    }

    // sidebar leaves (properties, outline, the temporary custom command tab, etc.) are not a focused file change
    const root = leaf?.getRoot();
    if (!leaf || root === this.app.workspace.leftSplit || root === this.app.workspace.rightSplit) {
      return;
    }

    const currentActiveFile = this.app.workspace.getActiveFile();
    const lastActiveFileExists = this.lastActiveFile == null ? false : await this.app.vault.adapter.exists(this.lastActiveFile.path);

    if (!this.settings.lintOnFileChange || !lastActiveFileExists || this.lastActiveFile === currentActiveFile || !this.isMarkdownFile(this.lastActiveFile) || this.shouldIgnoreFile(this.lastActiveFile)) {
      this.lastActiveFile = currentActiveFile;
      return;
    }

    const errorTemplateString = getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'';
    const useLogTemplateInNotice = false;
    try {
      await this.runLinterFile(this.lastActiveFile, errorTemplateString, useLogTemplateInNotice, true);
    } catch (error) {
      handleLintError(this.lastActiveFile, error instanceof Error ? error : new Error(String(error)), userClickTimeout, errorTemplateString, useLogTemplateInNotice);
    } finally {
      this.lastActiveFile = currentActiveFile;
    }
  }

  shouldIgnoreFile(file: TFile): boolean {
    if (this.settings.ignoreFilesOutsideVault && file instanceof TExternalFile) {
      return true;
    }

    for (const folder of this.settings.foldersToIgnore) {
      // make sure that we check that the folder name is exactly at the start of the path
      // which prevent incorrect matches see https://github.com/platers/obsidian-linter/issues/1208
      if (folder.length > 0 && file.path.startsWith(normalizePath(folder) + '/')) {
        return true;
      }
    }

    for (const fileToIgnore of this.settings.filesToIgnore) {
      if (!fileToIgnore.match) {
        continue;
      }

      const fileNameRegex = new RegExp(`${fileToIgnore.match}`, fileToIgnore.flags);
      if (fileNameRegex.test(file.path)) {
        return true;
      }
    }

    return false;
  }

  isMarkdownFile(file: TFile): boolean {
    return file && (file.extension === 'md' || this.settings.additionalFileExtensions.includes(file.extension));
  }

  async runLinterFile(file: TFile, errorTemplateString: string, useLogTemplateInNotice: boolean, lintingLastActiveFile: boolean = false) {
    this.lintFileManager.lintFile({ file: file, errorNoticeTimeout: userClickTimeout, useLogTemplateInNotice: useLogTemplateInNotice, errorTemplateString: errorTemplateString }, async (runOptions: RunLinterRulesOptions) => {
      if (runOptions.skipFile) {
        return;
      }

      // there is not good information to go off of since the original leaf does not exist, so we must read the existing value from the vault and then apply the changes accordingly
      const currentFileText = stripCr(await this.app.vault.read(file));
      if (runOptions.oldText == currentFileText) {
        if (runOptions.oldText != runOptions.newText) {
          await this.app.vault.modify(file, runOptions.newText);

          if (lintingLastActiveFile) {
            const message = getTextInLanguage('logs.file-change-lint-message-start') + ' ' + file.path;
            if (this.settings.displayLintOnFileChangeNotice) {
              new Notice(message);
            }

            logInfo(message);
          }

          // when a change is made to the file we know that the cache will update down the road
          // so we can defer running the custom commands to the cache callback
          this.fileLintFiles.add(file);
        } else {
          await this.runCustomCommandsInSidebar(file);
        }
      } else {
        new Notice(getTextInLanguage('logs.file-content-changed-mid-lint').replace('{FILE_NAME}', file.path), 5000);
      }
    });
  }

  async migrateOldFrontmatterKeysInAllFiles() {
    const files = this.app.vault.getMarkdownFiles().filter((file) => !this.shouldIgnoreFile(file));
    const errorTemplateString = getTextInLanguage('commands.migrate-old-frontmatter-keys.error-message') + ' \'{FILE_PATH}\'';
    let migratedFiles = 0;
    let errors = 0;
    for (const file of files) {
      try {
        // only the old keys change, so this does not go through the rules and runs on files with all rules disabled too
        await this.app.vault.process(file, (data: string) => {
          const text = stripCr(data);
          const newText = moveOldLinterKeysIntoLinterNamespace(text);
          if (newText === text) {
            return data;
          }

          migratedFiles++;
          return newText;
        });
      } catch (error) {
        errors++;
        handleLintError(file, error instanceof Error ? error : new Error(String(error)), userClickTimeout, errorTemplateString, true);
      }
    }

    const successMessage = getTextInLanguage('commands.migrate-old-frontmatter-keys.success-message').replace('{NUM}', migratedFiles.toString());
    if (errors === 0) {
      new Notice(successMessage, userClickTimeout);
    } else {
      const errorMessage = errors === 1 ? getTextInLanguage('commands.migrate-old-frontmatter-keys.errors-message-singular') : getTextInLanguage('commands.migrate-old-frontmatter-keys.errors-message-plural').replace('{ERROR_COUNT}', errors.toString());
      new Notice(successMessage + ' ' + errorMessage, userClickTimeout);
    }
  }

  async runLinterAllFiles(app: App) {
    const files = app.vault.getMarkdownFiles().filter((file) => !this.shouldIgnoreFile(file));
    const errorTemplateString = getTextInLanguage('commands.lint-all-files.error-message') + ' \'{FILE_PATH}\'';
    const useLogTemplateInNotice = true;

    this.lintFileManager.lintBatch(files, userClickTimeout, errorTemplateString, useLogTemplateInNotice, async (runOptions: RunLinterRulesOptions) => {
      if (runOptions.skipFile) {
        return;
      }

      const file = this.getFileFromPath(runOptions.fileInfo.path);
      await this.handleLintResultForFileInBackground(runOptions, file, false);
    }, async (completed: number, errors: number) => {
      if (errors === 0) {
        new Notice(getTextInLanguage('commands.lint-all-files.success-message'), userClickTimeout);
      } else {
        const errorMessage = errors === 1 ? getTextInLanguage('commands.lint-all-files.errors-message-singular') : getTextInLanguage('commands.lint-all-files.errors-message-plural').replace('{NUM}', errors.toString());
        new Notice(errorMessage, userClickTimeout);
      }
    });
  }

  async runLinterAllFilesInFolder(folder: TFolder) {
    logInfo(getTextInLanguage('logs.folder-lint') + folder.name);

    const filesInFolder = this.getAllFilesInFolder(folder);
    const files = filesInFolder.filter((file) => !this.shouldIgnoreFile(file));
    const errorTemplateString = getTextInLanguage('commands.lint-all-files-in-folder.error-message') + ' \'{FILE_PATH}\'';
    const useLogTemplateInNotice = true;
    this.lintFileManager.lintBatch(files, userClickTimeout, errorTemplateString, useLogTemplateInNotice, async (runOptions: RunLinterRulesOptions) => {
      if (runOptions.skipFile) {
        return;
      }

      const file = this.getFileFromPath(runOptions.fileInfo.path);
      await this.handleLintResultForFileInBackground(runOptions, file, false);
    }, async (completed: number, errors: number) => {
      const lintedFiles = completed + errors;
      if (errors === 0) {
        new Notice(getTextInLanguage('commands.lint-all-files-in-folder.success-message').replace('{NUM}', lintedFiles.toString()).replace('{FOLDER_NAME}', folder.name), userClickTimeout);
      } else {
        const errorMessageText = errors === 1 ? getTextInLanguage('commands.lint-all-files-in-folder.message-singular').replace('{NUM}', lintedFiles.toString()).replace('{FOLDER_NAME}', folder.name) :
          getTextInLanguage('commands.lint-all-files-in-folder.message-plural').replace('{FILE_COUNT}', lintedFiles.toString()).replace('{FOLDER_NAME}', folder.name).replace('{ERROR_COUNT}', errors.toString());
        new Notice(errorMessageText, userClickTimeout);
      }
    });
  }

  // handles the creation of the folder linting modal since this happens in multiple places and it should be consistent
  createFolderLintModal(folder: TFolder) {
    if (this.settings.suppressLintAllFilesInFolderConfirmationModal) {
      void this.runLinterAllFilesInFolder(folder);
      return;
    }

    const startMessage = getTextInLanguage('commands.lint-all-files-in-folder.start-message').replace('{FOLDER_NAME}', folder.name);
    const submitBtnText = getTextInLanguage('commands.lint-all-files-in-folder.submit-button-text').replace('{FOLDER_NAME}', folder.name);
    const submitBtnNoticeText = getTextInLanguage('commands.lint-all-files-in-folder.submit-button-notice-text').replace('{FOLDER_NAME}', folder.name);
    new LintConfirmationModal(this.app, startMessage, submitBtnText, submitBtnNoticeText, () => this.runLinterAllFilesInFolder(folder), this.settings.lintCommands && this.settings.lintCommands.length > 0, async () => {
      this.settings.suppressLintAllFilesInFolderConfirmationModal = true;
      await this.saveSettings();
    }).open();
  }

  async runLinterEditor(editor: Editor, extraCallback?: (runOptions: RunLinterRulesOptions) => Promise<void>) {
    setCollectLogs(this.settings.recordLintOnSaveLogs);
    clearLogs();

    logInfo(getTextInLanguage('logs.linter-run'));

    const file = this.app.workspace.getActiveFile();
    const errorTemplateString = getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'';
    const useLogTemplateInNotice = false;
    try {
      this.lintFileManager.lintFile({ file: file, errorNoticeTimeout: userClickTimeout, useLogTemplateInNotice: useLogTemplateInNotice, errorTemplateString: errorTemplateString }, async (runOptions: RunLinterRulesOptions) => {
        if (runOptions.skipFile) {
          if (extraCallback) {
            await extraCallback(runOptions);
          }

          setCollectLogs(false);
          return;
        }

        const currentFile = this.app.workspace.getActiveFile();
        const currentEditor = this.getEditor();
        // Obsidian does not write the editor's text to the file in Reading view, so the file has to be updated instead
        if (file == currentFile && !this.isInReadingView()) {
          // when the editor has not changed between lints, the change can be made.
          if (runOptions.oldText === stripCr(currentEditor.getValue())) {
            this.applyEditorTextChange(runOptions.oldText, runOptions.newText, currentEditor, file);
          } else {
            new Notice(getTextInLanguage('logs.file-content-changed-mid-lint').replace('{FILE_NAME}', file.path), 5000);
          }
        } else {
          await this.handleLintResultForFileInBackground(runOptions, file, true);
        }

        if (extraCallback) {
          await extraCallback(runOptions);
        }

        setCollectLogs(false);
      }, editor.getValue());
    } catch (error) {
      handleLintError(file, error instanceof Error ? error : new Error(String(error)), userClickTimeout, errorTemplateString, useLogTemplateInNotice);

      setCollectLogs(false);
    }
  }

  async previewLinterEditor(editor: Editor) {
    setCollectLogs(this.settings.recordLintOnSaveLogs);
    clearLogs();

    logInfo(getTextInLanguage('logs.linter-run'));

    const file = this.app.workspace.getActiveFile();
    try {
      const errorTemplateString = getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'';
      this.lintFileManager.lintFile({ file: file, errorNoticeTimeout: userClickTimeout, useLogTemplateInNotice: false, errorTemplateString: errorTemplateString }, async (runOptions: RunLinterRulesOptions) => {
        void this.openDiffPreview(getTextInLanguage('notice-text.lint-preview-title'), runOptions.oldText, runOptions.newText, editor, file);

        setCollectLogs(false);
      });
    } catch (error) {
      handleLintError(file, error instanceof Error ? error : new Error(String(error)), userClickTimeout, getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'', false);
      setCollectLogs(false);
      return;
    }

  }

  private async openDiffPreview(title: string, oldText: string, newText: string, editor: Editor, file: TFile) {
    if (!this.settings.enableDiffPreviewView) {
      return;
    }

    const leaf = await this.getDiffPreviewLeaf();
    const view = leaf.view as DiffPreviewView;
    view.setPreview({
      title,
      oldText,
      newText,
      applyAction: () => {
        this.applyEditorTextChange(oldText, newText, editor, file);
      },
    });
    await this.app.workspace.revealLeaf(leaf);
  }

  private applyEditorTextChange(oldText: string, newText: string, editor: Editor, file: TFile) {
    const changes = this.updateEditor(oldText, newText, editor);
    const charsAdded = changes.map((change) => change[0] == DiffMatchPatch.DIFF_INSERT ? change[1].length : 0).reduce((a, b) => a + b, 0);
    const charsRemoved = changes.map((change) => change[0] == DiffMatchPatch.DIFF_DELETE ? change[1].length : 0).reduce((a, b) => a + b, 0);

    this.displayChangedMessage(charsAdded, charsRemoved);

    // run custom commands now since no change was made
    if (!charsAdded && !charsRemoved) {
      void this.runCustomCommands(file);
    } else {
      this.updateFileDebouncerText(file, newText);
      this.editorLintFiles.push(file);
    }
  }

  private calculateCharDiff(oldText: string, newText: string): [charsAdded: number, charsRemoved: number] {
    const dmp = new DiffMatchPatch.diff_match_patch();
    const changes = dmp.diff_main(oldText, newText);

    const charsAdded = changes.map((change) => change[0] == DiffMatchPatch.DIFF_INSERT ? change[1].length : 0).reduce((a, b) => a + b, 0);
    const charsRemoved = changes.map((change) => change[0] == DiffMatchPatch.DIFF_DELETE ? change[1].length : 0).reduce((a, b) => a + b, 0);

    return [charsAdded, charsRemoved];
  }

  private async getDiffPreviewLeaf(): Promise<WorkspaceLeaf> {
    let leaf = this.app.workspace.getLeavesOfType(diffPreviewViewType)[0];
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf('split');
      await leaf.setViewState({ type: diffPreviewViewType, active: true });
    }

    return leaf;
  }

  /**
   * Makes the background worker pool match the saved count.
   * A saved value outside 1 to 3 is brought back into that range first.
   */
  applyBackgroundWorkerCount() {
    const count = clampBackgroundWorkerCount(this.settings.backgroundWorkerCount);
    this.settings.backgroundWorkerCount = count;
    if (this.lintFileManager.numWorkers === count) {
      return;
    }

    this.lintFileManager.numWorkers = count;
    this.lintFileManager.restartWorkers();
  }

  // based on https://github.com/liamcain/obsidian-calendar-ui/blob/03ceecbf6d88ef260dadf223ee5e483d98d24ffc/src/localization.ts#L85-L109
  async setOrUpdateMomentInstance() {
    const obsidianLang: string = getLanguage() || 'en';
    const systemLang = navigator.language?.toLowerCase();

    let momentLocale = langToMomentLocale[obsidianLang as keyof typeof langToMomentLocale];

    if (this.settings.linterLocale !== 'system-default') {
      momentLocale = this.settings.linterLocale;
    } else if (systemLang.startsWith(obsidianLang)) {
      // If the system locale is more specific (en-gb vs en), use the system locale.
      momentLocale = systemLang;
    }

    this.momentLocale = momentLocale;
    const oldLocale = moment.locale();
    const currentLocale = moment.locale(momentLocale);
    logDebug(getTextInLanguage('logs.moment-locale-not-found').replace('{MOMENT_LOCALE}', momentLocale).replace('{CURRENT_LOCALE}', currentLocale));

    moment.locale(oldLocale);
  }

  private async makeSureSettingsFilledInAndCleanupSettings() {
    let updateMade = false;

    // migrate settings over to the new format if they are using the now deprecated format that uses
    // actual settings names for the key in the json
    if (!this.settings.settingsConvertedToConfigKeyValues) {
      updateMade = await this.moveConfigValuesToKeyBasedFormat();
    }

    if (!this.settings.textAreaSettingsConvertedToListItemSettings) {
      updateMade = await this.moveTextAreaSettingsToListItemSettings();
    }

    if (!this.settings.defaultArrayStyleMovedToCommonStyles) {
      updateMade = await this.moveDefaultArrayStyleToCommonStyles() || updateMade;
    }

    if (this.settings.commonStyles.aliasArrayStyle != ArrayFormats.SingleLine && this.settings.commonStyles.aliasArrayStyle != ArrayFormats.MultiLine) {
      this.settings.commonStyles.aliasArrayStyle = ArrayFormats.SingleLine;
      updateMade = true;
    }

    if (this.settings.commonStyles.tagArrayStyle != ArrayFormats.SingleLine && this.settings.commonStyles.tagArrayStyle != ArrayFormats.MultiLine) {
      this.settings.commonStyles.tagArrayStyle = ArrayFormats.SingleLine;
      updateMade = true;
    }

    // check for and fix invalid settings
    let noticeText = 'Obsidian Linter:';
    let conflictingRulePresent = false;
    if (this.settings.ruleConfigs['header-increment'] && this.settings.ruleConfigs['header-increment'].enabled && this.settings.ruleConfigs['header-increment']['start-at-h2'] &&
      this.settings.ruleConfigs['file-name-heading'] && this.settings.ruleConfigs['file-name-heading'].enabled
    ) {
      this.settings.ruleConfigs['header-increment']['start-at-h2'] = false;
      updateMade = true;
      conflictingRulePresent = true;

      noticeText += '\n' + getTextInLanguage('disabled-conflicting-rule-notice').replace('{NAME_1}', getTextInLanguage('rules.header-increment.start-at-h2.name')).replace('{NAME_2}', getTextInLanguage('rules.file-name-heading.name'));
    }

    if (this.settings.ruleConfigs['paragraph-blank-lines'] && this.settings.ruleConfigs['paragraph-blank-lines'].enabled &&
      this.settings.ruleConfigs['two-spaces-between-lines-with-content'] && this.settings.ruleConfigs['two-spaces-between-lines-with-content'].enabled
    ) {
      this.settings.ruleConfigs['paragraph-blank-lines'].enabled = false;
      updateMade = true;

      if (conflictingRulePresent) {
        noticeText += '\n';
      }
      conflictingRulePresent = true;

      noticeText += '\n' + getTextInLanguage('disabled-conflicting-rule-notice').replace('{NAME_1}', getTextInLanguage('rules.paragraph-blank-lines.name')).replace('{NAME_2}', getTextInLanguage('rules.two-spaces-between-lines-with-content.name'));
    }

    if (conflictingRulePresent) {
      new Notice(noticeText, userClickTimeout);
    }

    // make sure to load the defaults of any missing rules to make sure they do not cause issues on the settings page
    for (const rule of rules) {
      const ruleDefaults = rule.getDefaultOptions();
      if (!this.settings.ruleConfigs[rule.alias]) {
        this.settings.ruleConfigs[rule.alias] = ruleDefaults;
        updateMade = true;
        continue;
      }

      // make sure new/empty settings on a rule that exists get filled in with their default value as well
      for (const key of Object.keys(ruleDefaults)) {
        if (!Object.hasOwn(this.settings.ruleConfigs[rule.alias], key)) {
          this.settings.ruleConfigs[rule.alias][key] = ruleDefaults[key];
          updateMade = true;
        }
      }
    }

    // make sure that all custom replacements have the enabled property
    for (const customReplace of this.settings.customRegexes) {
      if (!Object.hasOwn(customReplace, 'enabled')) {
        customReplace.enabled = true;
        updateMade = true;
      }
    }

    // make sure that all custom commands have the enabled property
    for (const customCommand of this.settings.lintCommands) {
      if (!Object.hasOwn(customCommand, 'enabled')) {
        customCommand.enabled = true;
        updateMade = true;
      }
    }

    if (updateMade) {
      await this.saveSettings();
    }
  }

  private createDebouncedFileUpdate(): Debouncer<[TFile, Editor], Promise<void>> {
    let delay = 5000;
    switch (this.settings.ruleConfigs['yaml-timestamp']['update-on-file-contents-updated'] ?? AfterFileChangeLintTimes.Never) {
      case AfterFileChangeLintTimes.After10Seconds:
        delay = 10000;
        break;
      case AfterFileChangeLintTimes.After15Seconds:
        delay = 15000;
        break;
      case AfterFileChangeLintTimes.After30Seconds:
        delay = 30000;
        break;
      case AfterFileChangeLintTimes.After1Minute:
        delay = 60000;
        break;
    }

    return debounce(
      async (file: TFile, editor: Editor) => {
        if (!this.activeFileChangeDebouncer.has(file.path)) {
          logWarn(getTextInLanguage('logs.file-change-yaml-lint-warning'));
          return;
        }

        const activeFileChangeInfo = this.activeFileChangeDebouncer.get(file.path);
        activeFileChangeInfo.isRunning = true;

        try {
          const editorValue = stripCr(editor.getValue());
          const cachedValue = stripCr(await this.app.vault.cachedRead(file));
          const editorIsWholeFile = editorValue === cachedValue;

          // lints the file as it is when the write happens, not an earlier read: the file may have been written
          // since then, or be empty part way through a write from outside Obsidian, which must not get frontmatter added
          const lintCurrentFileText = async () => {
            await this.app.vault.process(file, (data: string) => {
              const currentText = stripCr(data);
              if (currentText.trim() === '') {
                logInfo(getTextInLanguage('logs.file-change-yaml-lint-skipped-empty'));
                return data;
              }

              if (currentText === activeFileChangeInfo.originalText) {
                logInfo(getTextInLanguage('logs.file-change-yaml-lint-skipped'));
                return data;
              }

              logInfo(getTextInLanguage('logs.file-change-yaml-lint-run'));
              try {
                return runYAMLTimestampByItself(createRunLinterRulesOptions(currentText, file, this.momentLocale, this.settings, null));
              } catch (error) {
                handleLintError(file, error instanceof Error ? error : new Error(String(error)), userClickTimeout, getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'', false);
                return data;
              }
            });
          };

          if (editorIsWholeFile && editorValue.trim() === '') {
            logInfo(getTextInLanguage('logs.file-change-yaml-lint-skipped-empty'));
          } else if (editorIsWholeFile) {
            const oldText = editorValue;
            if (oldText != activeFileChangeInfo.originalText) {
              const markdownInfo = activeFileChangeInfo.markdownInfo;
              if (markdownInfo instanceof MarkdownView && markdownInfo.getState().mode !== 'source') {
                await lintCurrentFileText();
              } else if (markdownInfo instanceof MarkdownView) {
                logInfo(getTextInLanguage('logs.file-change-yaml-lint-run'));
                let newText: string;
                try {
                  newText = runYAMLTimestampByItself(createRunLinterRulesOptions(oldText, file, this.momentLocale, this.settings, null));
                } catch (error) {
                  handleLintError(file, error instanceof Error ? error : new Error(String(error)), userClickTimeout, getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'', false);
                  return;
                }

                this.updateEditor(oldText, newText, editor);
              }
            } else {
              logInfo(getTextInLanguage('logs.file-change-yaml-lint-skipped'));
            }
          } else if (cachedValue != activeFileChangeInfo.originalText) {
            await lintCurrentFileText();
          } else {
            logInfo(getTextInLanguage('logs.file-change-yaml-lint-skipped'));
          }
        } finally {
          // clear the entry on every path, or the timer never runs for this file again
          this.activeFileChangeDebouncer.delete(file.path);
          activeFileChangeInfo.isRunning = false;
        }
      },
      delay,
      true,
    );
  }

  private updateEditor(oldText: string, newText: string, editor: Editor): DiffMatchPatch.Diff[] {
    const dmp = new DiffMatchPatch.diff_match_patch();
    const changes = dmp.diff_main(oldText, newText);
    // Batched offsets refer to the pre-transaction document; serialized line endings can invalidate that basis.
    const docLength = editor.cm.state.doc.length;
    let changeMade = false;
    if (oldText.length !== docLength) {
      editor.cm.dispatch({ changes: { from: 0, to: docLength, insert: newText }, filter: false });
      changeMade = true;
    } else {
      const editorChanges = diffToEditorChanges(changes);
      if (editorChanges.length > 0) {
        // Bypass the transaction filter that prevents editor.replaceRange from working in Live Preview.
        editor.cm.dispatch({ changes: editorChanges, filter: false });
        changeMade = true;
      }
    }

    // If the file content is empty, move the cursor to the end of the lint content.
    // This is mostly meant to deal with https://github.com/platers/obsidian-linter/issues/1646
    if (changeMade && oldText.length === 0) {
      editor.setCursor(newText.length - 1);
    }

    return changes;
  }

  private displayChangedMessage(charsAdded: number, charsRemoved: number) {
    const suppressMessageWhenNoChange = this.settings.suppressMessageWhenNoChange ?? false;
    if (this.settings.displayChanged) {
      if (suppressMessageWhenNoChange && charsAdded + charsRemoved === 0) {
        return;
      }
      const message = dedent`
        ${charsAdded} ${getTextInLanguage('notice-text.characters-added')}
        ${charsRemoved} ${getTextInLanguage('notice-text.characters-removed')}
      `;
      new Notice(message);
    }
  }

  // based on https://github.com/chrisgrieser/obsidian-smarter-paste/blob/master/main.ts#L43-L79
  // INFO: to inspect clipboard content types, use https://evercoder.github.io/clipboard-inspector/
  async modifyPasteEvent(clipboardEv: ClipboardEvent, editor: Editor): Promise<void> {
    // abort when pane isn't markdown editor
    if (!editor) return;
    // abort when clipboard contains an image (or is empty)
    // check for plain text, since 'getData("text/html")' ignores plain-text
    const plainClipboard = clipboardEv.clipboardData.getData('text/plain');
    if (!plainClipboard) return;

    // Abort when clipboard has URL, to prevent conflict with the plugins
    // Auto Title Link & Paste URL into Selection
    // because otherwise having 2 URLs cause Obsidian-breaking conflict.
    // Note: it looks like those two plugins look for an exact match for a URL,
    // so we will too.
    const text = plainClipboard.trim();
    // fixes https://github.com/platers/obsidian-linter/issues/1446
    // for some reason when you run a global regex on a string it keeps track
    // of how far it got in that string the last time it ran on it. Hence
    // pasting the same string 2 times results in 1 match and 1 non-match.
    // Resetting last index handles this issue.
    urlRegex.lastIndex = 0;
    if (urlRegex.test(text)) {
      logWarn(getTextInLanguage('logs.paste-link-warning'));
      return;
    }

    // prevent default pasting & abort when not successful
    clipboardEv.stopPropagation();
    clipboardEv.preventDefault();
    if (!clipboardEv.defaultPrevented) return;

    // use Turndown via Obsidian API to emulate "Auto Convert HTML" setting
    const convertHtmlEnabled = this.app.vault.getConfig('autoConvertHtml');
    const htmlClipText = clipboardEv.clipboardData.getData('text/html');
    // make sure that we skip handling Obsidian editor based html copied text as the plaintext is the way it will be pasted as as opposed
    // to what is created by converting the provided HTML to markdown
    // see https://github.com/platers/obsidian-linter/issues/1471
    let clipboardText = htmlClipText && convertHtmlEnabled && htmlClipText.indexOf('<!-- obsidian -->') === -1 ? htmlToMarkdown(htmlClipText) : plainClipboard;

    // if everything went well, run clipboard modifications (passing in current line and text to paste)
    const cursorSelections = editor.listSelections();
    if (cursorSelections.length === 1) {
      const cursorSelection = cursorSelections[0];
      clipboardText = runPasteLint(this.getLineContent(editor, cursorSelection),
        editor.getSelection() ?? '',
        createRunLinterRulesOptions(clipboardText, null, this.momentLocale, this.settings, null),
      );

      editor.replaceSelection(clipboardText);
    } else {
      this.handleMultiCursorPaste(editor, cursorSelections, clipboardText);
    }
  }

  /**
   * Goes ahead and makes sure that each cursor has the proper paste value and only gets that text pasted there instead of at each cursor.
   * @param {Editor} editor - The codemirror editor where the content is located.
   * @param {EditorSelection[]} cursorSelections - The cursor selections made by the user.
   * @param {string} clipboardText - The clipboard text that is to be pasted, but first needs to be converted to the proper paste value for each cursor.
   */
  handleMultiCursorPaste(editor: Editor, cursorSelections: EditorSelection[], clipboardText: string) {
    const pasteContentPerCursor = this.convertContentIntoProperPasteContent(cursorSelections, clipboardText);
    const editorChange: EditorChange[] = [];

    cursorSelections.forEach((cursorSelection: EditorSelection, index: number) => {
      clipboardText = runPasteLint(this.getLineContent(editor, cursorSelection), editor.getRange(cursorSelection.anchor, cursorSelection.head) ?? '', createRunLinterRulesOptions(pasteContentPerCursor[index], null, this.momentLocale, this.settings, null));
      editorChange.push({
        text: clipboardText,
        from: cursorSelection.anchor,
        to: cursorSelection.head,
      });
    });

    // make sure that they are considered one change so that undo will only need to happen once for a multicursor paste
    editor.transaction({
      changes: editorChange,
    });
  }

  /**
   * Divvies up the clipboard text between the multiple cursors and makes sure they either have the whole clipboard text or an even amount of lines from the the clipboard text.
   * @param {EditorSelection[]} cursorSelections - The cursor selections made by the user.
   * @param {string} clipboardText - The clipboard text that is to be pasted, but first needs to be converted to the proper paste value for each cursor.
   * @return {string[]} The content to paste at each cursor which is either the clipboard text or an even division of the clipboard text if there is a multiple
   * of the amount of cursors that is equal to the amount of lines clipboard text.
   */
  convertContentIntoProperPasteContent(cursorSelections: EditorSelection[], clipboardText: string): string[] {
    const clipboardLines = clipboardText.split('\n');
    const contentToPasteForEachCursor: string[] = [];
    if (clipboardLines.length % cursorSelections.length !== 0) {
      for (let index = 0; index < cursorSelections.length; index++) {
        contentToPasteForEachCursor.push(clipboardText);
      }
    } else {
      const numberOfLinesPerCursorSelection = clipboardLines.length / cursorSelections.length;
      let contentToPasteForCursorSelection = '';
      for (let index = 0; index < clipboardLines.length; index++) {
        contentToPasteForCursorSelection += clipboardLines[index];

        // if we are the last index or if the next index should start the next cursor selection paste content, add the cursor selection content to its proper location
        if (index + 1 === cursorSelections.length || ((index + 1) % numberOfLinesPerCursorSelection === 0)) {
          contentToPasteForEachCursor.push(contentToPasteForCursorSelection);
          contentToPasteForCursorSelection = '';
        }
      }
    }

    return contentToPasteForEachCursor;
  }

  async pasteAsPlainText(editor: Editor): Promise<void> {
    const clipboardContent = await navigator.clipboard.readText();
    if (!clipboardContent) {
      new Notice(getTextInLanguage('notice-text.empty-clipboard'), userClickTimeout);
      return;
    }

    editor.replaceSelection(clipboardContent);
  }

  setCustomCommandCallback(callback: (file: TFile) => Promise<void>) {
    warn(getTextInLanguage('logs.custom-command-callback-warning'));
    this.customCommandsCallback = callback;
  }

  private async runCustomCommandsInSidebar(file: TFile) {
    if (!this.settings.lintCommands || this.settings.lintCommands.length == 0 || !this.hasCustomCommands) {
      return;
    }

    await this.customCommandsLock.acquire('command', async () => {
      // track the leaf rather than the editor so focus also returns to non-markdown views like bases and canvases
      const previousLeaf = this.app.workspace.getActiveViewOfType(View)?.leaf;
      const sidebarTab = this.app.workspace.getRightLeaf(true);

      try {
        await sidebarTab.openFile(file, { active: true });
        const markdownView = this.getMarkdownView();
        await runCustomCommands(this.settings.lintCommands, this.app.commands, markdownView);
        if (this.customCommandsCallback) {
          await this.customCommandsCallback(file);
        }
      } finally {
        sidebarTab.detach();
        if (previousLeaf) {
          this.app.workspace.setActiveLeaf(previousLeaf, { focus: true });
        }
      }
    });
  }

  private async handleLintResultForFileInBackground(runOptions: RunLinterRulesOptions, file: TFile, displayCharactersChanged: boolean) {
    // there is not good information to go off of since the original leaf does not exist, so we must read the existing value from the vault and then apply the changes accordingly
    const currentFileText = stripCr(await this.app.vault.read(file));
    if (runOptions.oldText == currentFileText) {
      if (displayCharactersChanged) {
        const [charsAdded, charsRemoved] = this.calculateCharDiff(runOptions.oldText, runOptions.newText);
        this.displayChangedMessage(charsAdded, charsRemoved);
      }

      if (runOptions.oldText != runOptions.newText) {
        await this.app.vault.modify(file, runOptions.newText);

        // when a change is made to the file we know that the cache will update down the road
        // so we can defer running the custom commands to the cache callback
        this.fileLintFiles.add(file);
      } else {
        await this.runCustomCommandsInSidebar(file);
      }
    } else {
      new Notice(getTextInLanguage('logs.file-content-changed-mid-lint').replace('{FILE_NAME}', file.path), 5000);
    }
  }

  private async runCustomCommands(file: TFile) {
    if (!this.settings.lintCommands || this.settings.lintCommands.length == 0 || !this.hasCustomCommands) {
      return;
    }

    await this.customCommandsLock.acquire('command', async () => {
      try {
        const markdownView = this.getMarkdownView();
        await runCustomCommands(this.settings.lintCommands, this.app.commands, markdownView);
      } catch (error) {
        handleLintError(file, error instanceof Error ? error : new Error(String(error)), userClickTimeout, getTextInLanguage('commands.lint-file.error-message') + ' \'{FILE_PATH}\'', false);
      }

      if (this.customCommandsCallback) {
        await this.customCommandsCallback(file);
      }
    });
  }

  /**
   * Gets the current markdown editor if it exists {@link https://github.com/chrisgrieser/obsidian-smarter-paste/blob/master/main.ts#L37-L41|Obsidian Smarter Paste Source}
   * @return {Editor} Returns the current codemirror editor if there is an active view of type markdown or null if there is not one.
   */
  private getEditor(): Editor | null {
    const activeLeaf = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!activeLeaf) return null;
    return activeLeaf.editor;
  }

  private getMarkdownView(): MarkdownView | null {
    return this.app.workspace.getActiveViewOfType(MarkdownView) ?? null;
  }

  private isInReadingView(): boolean {
    return this.getMarkdownView()?.getMode() === 'preview';
  }

  /**
   * Makes sure to get the whole line where the cursor is at even if a selection is made.
   * @param {Editor} editor - The codemirror editor where the content is located.
   * @param {EditorSelection} selection - The codemirror editor selection where a cursor is at.
   * @return {string} The current line contents in the editor (i.e. the line where the cursor is)
   */
  private getLineContent(editor: Editor, selection: EditorSelection): string {
    return editor.getLine(selection.anchor.line);
  }

  private async moveConfigValuesToKeyBasedFormat(): Promise<boolean> {
    setLanguage('en');

    let updateMade = false;
    for (const rule of rules) {
      const ruleName = getTextInLanguage('rules.' + rule.alias + '.name' as LanguageStringKey);
      const ruleSettings = this.settings.ruleConfigs[ruleName];
      if (ruleSettings != undefined) {
        const ruleDescription = getTextInLanguage('rules.' + rule.alias + '.description' as LanguageStringKey);
        // move description config value to new setting location
        const newSettingValues: Record<string, unknown> = {
          enabled: ruleSettings[ruleDescription] ?? false,
        };

        // move option config values to new setting location
        for (const option of rule.options) {
          // skip the description of the setting
          if (option.configKey === 'enabled') {
            continue;
          }

          const configKeyName = getTextInLanguage('rules.' + rule.alias + '.' + option.configKey + '.name' as LanguageStringKey);
          newSettingValues[option.configKey] = ruleSettings[configKeyName] ?? option.defaultValue;
        }

        this.settings.ruleConfigs[rule.alias] = newSettingValues;
        delete this.settings.ruleConfigs[ruleName];

        updateMade = true;
      }
    }

    this.settings.settingsConvertedToConfigKeyValues = true;
    await this.saveSettings();

    setLanguage(getLanguage());

    return updateMade;
  }

  private async moveTextAreaSettingsToListItemSettings(): Promise<boolean> {
    const defaultSplitter = /\n/;
    const textAreaToListItemMigrations: { ruleName: string, key: string, splitter: RegExp }[] = [
      {
        ruleName: 'auto-correct-common-misspellings',
        key: 'ignore-words',
        splitter: wordSplitterRegex,
      },
      {
        ruleName: 'capitalize-headings',
        key: 'ignore-words',
        splitter: wordSplitterRegex,
      },
      {
        ruleName: 'capitalize-headings',
        key: 'lowercase-words',
        splitter: wordSplitterRegex,
      },
      {
        ruleName: 'dedupe-yaml-array-values',
        key: 'ignore-keys',
        splitter: wordSplitterRegex,
      },
      {
        ruleName: 'force-yaml-escape',
        key: 'force-yaml-escape-keys',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'format-yaml-array',
        key: 'force-multi-line-array-style',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'format-yaml-array',
        key: 'force-single-line-array-style',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'insert-yaml-attributes',
        key: 'text-to-insert',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'move-tags-to-yaml',
        key: 'tags-to-ignore',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'remove-yaml-keys',
        key: 'yaml-keys-to-remove',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'sort-yaml-array-values',
        key: 'ignore-keys',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'sort-yaml-array-values',
        key: 'ignore-keys',
        splitter: defaultSplitter,
      },
      {
        ruleName: 'yaml-key-sort',
        key: 'yaml-key-priority-sort-order',
        splitter: defaultSplitter,
      },
    ];

    let updateMade = false;
    for (const migration of textAreaToListItemMigrations) {
      const ruleSettings = this.settings.ruleConfigs[migration.ruleName];
      if (!ruleSettings) {
        // the value is empty, so it should be handled by the default values getting filled in
        continue;
      }

      const value = (ruleSettings as { [k: string]: string })[migration.key];
      if (ruleSettings != undefined && typeof value === 'string') {
        const replacementValue = value.split(migration.splitter);

        this.settings.ruleConfigs[migration.ruleName][migration.key] = replacementValue.length === 1 && replacementValue[0].trim() === '' ? [] : replacementValue;

        updateMade = true;
      }
    }

    this.settings.textAreaSettingsConvertedToListItemSettings = true;
    await this.saveSettings();

    return updateMade;
  }

  private async moveDefaultArrayStyleToCommonStyles(): Promise<boolean> {
    const updateMade = moveDefaultArrayStyleToCommonStyles(this.settings);

    this.settings.defaultArrayStyleMovedToCommonStyles = true;
    await this.saveSettings();

    return updateMade;
  }

  private getAllFilesInFolder(startingFolder: TFolder): TFile[] {
    const filesInFolder = [] as TFile[];
    const foldersToIterateOver = [startingFolder] as TFolder[];
    for (const folder of foldersToIterateOver) {
      for (const child of folder.children) {
        if (child instanceof TFile && this.isMarkdownFile(child)) {
          filesInFolder.push(child);
        } else if (child instanceof TFolder) {
          foldersToIterateOver.push(child);
        }
      }
    }

    return filesInFolder;
  }

  private updatePasteOverrideStatus() {
    for (const rule of ruleTypeToRules.get(RuleType.PASTE)) {
      if (rule.getOptions(this.settings)?.enabled) {
        this.overridePaste = true;
        return;
      }
    }

    this.overridePaste = false;
  }

  private updateHasCustomCommandStatus() {
    for (const customCommand of this.settings.lintCommands) {
      if (customCommand.id && customCommand.id.trim() != '' && customCommand.enabled) {
        this.hasCustomCommands = true;
        return;
      }
    }

    this.hasCustomCommands = false;
  }

  private updateFileDebouncerText(file: TFile, newText: string) {
    if (this.activeFileChangeDebouncer.has(file.path)) {
      this.activeFileChangeDebouncer.get(file.path).originalText = newText;
    }
  }

  private async addFileToIgnoreList(file: TFile) {
    this.settings.filesToIgnore.push({
      match: '^' + escapeRegExp(file.path) + '$',
      flags: '',
      label: '',
    });

    await this.saveSettings();
    this.settingsTab.update();
  }

  private async addFolderToIgnoreList(folder: TFolder) {
    this.settings.foldersToIgnore.push(folder.path);

    await this.saveSettings();
    this.settingsTab.update();
  }

  private getFileFromPath(filePath: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(filePath));
    if (file instanceof TFile) {
      return file;
    }

    return null;
  }
}

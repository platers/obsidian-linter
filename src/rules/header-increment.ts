import {Options, rulesDict, RuleType} from '../rules';
import RuleBuilder, {BooleanOptionBuilder, ExampleBuilder, OptionBuilderBase} from './rule-builder';
import dedent from 'ts-dedent';
import {BooleanOption} from '../option';
import {ConfirmRuleDisableModal} from '../ui/modals/confirm-rule-disable-modal';
import {App} from 'obsidian';
import LinterPlugin from '../main';
import {ProtectedRanges} from '../utils/protected-ranges';
import {textReplacement} from '../utils/strings';
import {applyNonOverlappingReplacements} from '../utils/text-edits';
import {TextRange} from '../utils/ignore-types';
import {parseMdast} from '@mnaoumov/obsidian-markdown-parser/mdast';
import {visit} from 'unist-util-visit';

class HeaderIncrementOptions implements Options {
  startAtH2?: boolean = false;
}

/**
 * Finds the ATX headings of a note that are outside the protected ranges, in document order.
 *
 * The tree has no headings in code, math or the YAML front matter, so only the custom ignore
 * sections are left to skip.
 * @param {string} text The note
 * @param {ProtectedRanges} protectedRanges The regions the rule must not change
 * @return {{range: TextRange, level: number}[]} The range of each heading's # marker and its level
 */
function findAtxHeadings(text: string, protectedRanges: ProtectedRanges): {range: TextRange, level: number}[] {
  const headings: {range: TextRange, level: number}[] = [];
  visit(parseMdast(text), 'heading', (node) => {
    const startIndex = node.position.start.offset;
    // A setext heading is underlined rather than marked with #, so it has no marker to change. Its text can still
    // start with a # (`#tag title` over `---`), so the marker must end at whitespace or the end of the heading.
    const marker = /^#{1,6}(?=\s|$)/.exec(text.slice(startIndex, node.position.end.offset));
    if (!marker) {
      return;
    }

    // the rule does not count a heading that follows a quote or list marker on its line (`> ### Quote`, `- ### Item`)
    const lineStartIndex = text.lastIndexOf('\n', startIndex) + 1;
    if (text.slice(lineStartIndex, startIndex).trim() !== '') {
      return;
    }

    const range = {startIndex, endIndex: startIndex + marker[0].length};
    if (!protectedRanges.isProtected(range.startIndex, range.endIndex)) {
      headings.push({range, level: node.depth});
    }
  });

  return headings;
}

@RuleBuilder.register
export default class HeaderIncrement extends RuleBuilder<HeaderIncrementOptions> {
  constructor() {
    super({
      nameKey: 'rules.header-increment.name',
      descriptionKey: 'rules.header-increment.description',
      type: RuleType.HEADING,
      ruleIgnoreTypes: [],
    });
  }
  get OptionsClass(): new () => HeaderIncrementOptions {
    return HeaderIncrementOptions;
  }
  apply(text: string, options: HeaderIncrementOptions, protectedRanges: ProtectedRanges): string {
    const replacements: textReplacement[] = [];
    let lastLevel = 0; // level of last header processed
    const minimumLevel = options.startAtH2 ? 2: 1;
    const headingLevelStartNumbers: Array<number> = [];
    // These are the heading level mappings for each heading level where the index + 1 is the heading level in the file
    // the value represents the new heading level to use with 0 meaning not mapped
    const headingLevels = [0, 0, 0, 0, 0, 0];
    const highestHeadingLevel = headingLevels.length;

    for (const {range, level} of findAtxHeadings(text, protectedRanges)) {
      if (headingLevels[level - 1] >= 0 && level < lastLevel) {
        let removeLevelTo = headingLevels.length;
        while (headingLevelStartNumbers.length !== 0 && level <= headingLevelStartNumbers[headingLevelStartNumbers.length - 1]) {
          removeLevelTo = headingLevelStartNumbers.pop();
        }

        // in the rare case that a heading is lower than the first header in the file, make sure to reset all values for headers
        if (headingLevelStartNumbers.length === 0) {
          removeLevelTo = 0;
        } else {
          removeLevelTo--;
        }

        for (let i = headingLevels.length - 1; i >= removeLevelTo; i--) {
          headingLevels[i] = 0;
        }
      }

      if (headingLevels[level - 1] <= 0) {
        const startingLevelToFillIn = lastLevel;
        let newHeadingLevel = headingLevelStartNumbers.length + minimumLevel;
        newHeadingLevel = newHeadingLevel <= highestHeadingLevel ? newHeadingLevel : highestHeadingLevel;

        for (let i = startingLevelToFillIn; i < level - 1; i++) {
          headingLevels[i] = newHeadingLevel - 1;
        }

        headingLevelStartNumbers.push(level);
        headingLevels[level - 1] = newHeadingLevel;
      }

      lastLevel = level;

      replacements.push({...range, value: '#'.repeat(headingLevels[level - 1])});
    }
    return applyNonOverlappingReplacements(text, replacements);
  }
  get exampleBuilders(): ExampleBuilder<HeaderIncrementOptions>[] {
    return [
      new ExampleBuilder({
        description: 'Heading levels are decremented as needed',
        before: dedent`
          # H1
          ### H3
          ### H3
          #### H4
          ###### H6
          ${''}
          We skipped a 2nd level heading
        `,
        after: dedent`
          # H1
          ## H3
          ## H3
          ### H4
          #### H6
          ${''}
          We skipped a 2nd level heading
        `,
      }),
      new ExampleBuilder({
        description: 'Skipped headings in sections that would be decremented will result in those headings not having the same meaning',
        before: dedent`
          # H1
          ### H3
          ${''}
          We skip from 1 to 3
          ${''}
          ###### H6
          ${''}
          We skip from 3 to 6 leaving out 4, 5, and 6. Thus headings level 4 and 5 will be treated like H3 above until another H2 or H1 is encountered
          ${''}
          ##### H5
          ${''}
          We skipped 5 previously so it will be treated the same as the H3 above since it was the next lowest header that was to be decremented
          ${''}
          ## H2
          ${''}
          This resets the decrement section so the H6 below is decremented to an H3
          ${''}
          ###### H6
        `,
        after: dedent`
          # H1
          ## H3
          ${''}
          We skip from 1 to 3
          ${''}
          ### H6
          ${''}
          We skip from 3 to 6 leaving out 4, 5, and 6. Thus headings level 4 and 5 will be treated like H3 above until another H2 or H1 is encountered
          ${''}
          ## H5
          ${''}
          We skipped 5 previously so it will be treated the same as the H3 above since it was the next lowest header that was to be decremented
          ${''}
          # H2
          ${''}
          This resets the decrement section so the H6 below is decremented to an H3
          ${''}
          ## H6
        `,
      }),
      new ExampleBuilder({
        description: 'When `Start header increment at heading level 2 = true`, H1s become H2s and the other headers are incremented accordingly',
        before: dedent`
          # H1 becomes H2
          #### H4 becomes H3
          ###### H6
          ## H2
          ###### H6
          # H1
          ## H2
        `,
        after: dedent`
          ## H1 becomes H2
          ### H4 becomes H3
          #### H6
          ## H2
          ### H6
          ## H1
          ### H2
        `,
        options: {
          startAtH2: true,
        },
      }),
    ];
  }
  get optionBuilders(): OptionBuilderBase<HeaderIncrementOptions>[] {
    return [
      new BooleanOptionBuilder({
        OptionsClass: HeaderIncrementOptions,
        nameKey: 'rules.header-increment.start-at-h2.name',
        descriptionKey: 'rules.header-increment.start-at-h2.description',
        optionsKey: 'startAtH2',
        onChange(value: boolean, app: App, plugin: LinterPlugin): void {
          const filenameHeadingEnableOption = rulesDict['file-name-heading'].options[0] as BooleanOption;

          if (value && filenameHeadingEnableOption.getValue(plugin)) {
            new ConfirmRuleDisableModal(app, 'rules.header-increment.start-at-h2.name', 'rules.file-name-heading.name', async () => {
              await filenameHeadingEnableOption.setValue(false, plugin);
            },
            async () => {
              await (rulesDict['header-increment'].options[1] as BooleanOption).setValue(false, plugin);
            }).open();
          }
        },
      }),
    ];
  }
}

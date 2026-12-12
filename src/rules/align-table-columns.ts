import { getAllTablesInText } from '../utils/mdast';
import { MarkdownTableFormatter } from '../utils/tables';
import { Options, RuleType } from '../rules';
import RuleBuilder, { ExampleBuilder, OptionBuilderBase } from './rule-builder';
import dedent from 'ts-dedent';
import { IgnoreTypes } from '../utils/ignore-types';
import { ProtectedRanges } from '../utils/protected-ranges';
import { getStartOfLineIndex, textReplacement } from '../utils/strings';
import { applyNonOverlappingReplacements, getEditsBetween } from '../utils/text-edits';
class AlignTableOptions implements Options {
}

@RuleBuilder.register
export default class AlignTable extends RuleBuilder<AlignTableOptions> {
  constructor() {
    super({
      nameKey: 'rules.align-table-columns.name',
      descriptionKey: 'rules.align-table-columns.description',
      type: RuleType.SPACING,
      ruleIgnoreTypes: [IgnoreTypes.yaml, IgnoreTypes.code, IgnoreTypes.math, IgnoreTypes.inlineMath, IgnoreTypes.wikiLink, IgnoreTypes.link],
    });
  }
  get OptionsClass(): new () => AlignTableOptions {
    return AlignTableOptions;
  }
  apply(text: string, options: AlignTableOptions, protectedRanges: ProtectedRanges): string {
    const projection = protectedRanges.projection();
    const tablePositions = getAllTablesInText(projection.text);

    if (tablePositions.length === 0) {
      return text;
    }

    const replacements: textReplacement[] = [];
    for (const tablePosition of tablePositions) {
      const tableText = projection.text.substring(tablePosition.startIndex, tablePosition.endIndex);
      const startOfLine = projection.text.substring(getStartOfLineIndex(projection.text, tablePosition.startIndex), tablePosition.startIndex);
      const fmt = new MarkdownTableFormatter();
      const formattedTable = fmt.formatTable(tableText, startOfLine, (cell, offset) => {
        const startIndex = projection.projectionToSource(tablePosition.startIndex + offset);
        const endIndex = projection.projectionToSource(tablePosition.startIndex + offset + cell.length);
        if (startIndex === undefined || endIndex === undefined) {
          return cell;
        }

        return text.substring(startIndex, endIndex);
      });

      for (const edit of getEditsBetween(tableText, formattedTable)) {
        const range = projection.editRangeToSource({
          startIndex: tablePosition.startIndex + edit.startIndex,
          endIndex: tablePosition.startIndex + edit.endIndex,
        });
        if (range) {
          replacements.push({ ...range, value: edit.value });
        }
      }
    }

    return applyNonOverlappingReplacements(text, replacements);
  }
  get exampleBuilders(): ExampleBuilder<AlignTableOptions>[] {
    return [
      new ExampleBuilder({
        description: 'Make sure columns are aligned properly',
        before: dedent`
          | Column 1 | Column 2 |
          |-------|-------|
          | foo1| bar1|
          | foo2 | bar2                  |
          | foo3   | bar3    |
        `,
        after: dedent`
          | Column 1 | Column 2 |
          |----------|----------|
          | foo1     | bar1     |
          | foo2     | bar2     |
          | foo3     | bar3     |
        `,
      }),
      new ExampleBuilder({
        description: 'Make sure column alignment works with CJK characters',
        before: dedent`
          | Column 1 | Column 2 |
          |-------|-------|
          | foo1| bar1|
          | CJK| 你好|
          | foo3   | bar3    |
        `,
        after: dedent`
          | Column 1 | Column 2 |
          |----------|----------|
          | foo1     | bar1     |
          | CJK      | 你好     |
          | foo3     | bar3     |
        `,
      }),
      new ExampleBuilder({
        description: 'Missing separators get added to the table if they are missing',
        before: dedent`
          | Column 1 | Column 2 |
          |-------|-------
          | foo1| bar1
          | CJK| 你好|
          | foo3   | bar3    |
        `,
        after: dedent`
          | Column 1 | Column 2 |
          |----------|----------|
          | foo1     | bar1     |
          | CJK      | 你好     |
          | foo3     | bar3     |
        `,
      }),
    ];
  }
  get optionBuilders(): OptionBuilderBase<AlignTableOptions>[] {
    return [];
  }
}

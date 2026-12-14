import dedent from 'ts-dedent';
import { ruleTest } from './common';
import AlignTable from '../src/rules/align-table-columns';

ruleTest({
  RuleBuilderClass: AlignTable,
  testCases: [
    {
      testName: 'Already aligned tables with ambiguous width Latin characters are left alone',
      before: dedent`
        | Column | Column |
        |--------|--------|
        | a      |        |
        | ßaa    |        |
        | üaa    |        |
        | üüü    |        |
        | é°±    |        |
      `,
      after: dedent`
        | Column | Column |
        |--------|--------|
        | a      |        |
        | ßaa    |        |
        | üaa    |        |
        | üüü    |        |
        | é°±    |        |
      `,
    },
    {
      testName: 'Make sure that formatting a table in a table in a blockqoute works just fine',
      before: dedent`
        > | Column 1 | Column 2 |
        > |-------|-------|
        > | foo1| bar1|
        > | foo2 | bar2                  |
        > | foo3   | bar3    |
      `,
      after: dedent`
        > | Column 1 | Column 2 |
        > |----------|----------|
        > | foo1     | bar1     |
        > | foo2     | bar2     |
        > | foo3     | bar3     |
      `,
    },
    {
      testName: 'Inconsistent line starts should be standardized to the same start as the first line (for better or worse)',
      before: dedent`
        > | Column 1 | Column 2 |
        >    |-------|-------|
         | foo1| bar1|
        > | foo2 | bar2                  |
        > | foo3   | bar3    |
      `,
      after: dedent`
        > | Column 1 | Column 2 |
        > |----------|----------|
        > | foo1     | bar1     |
        > | foo2     | bar2     |
        > | foo3     | bar3     |
      `,
    },
    {
      testName: 'Make sure that a blockquote with a list item is properly handled and made to be aligned',
      before: dedent`
        ${''}- An item
        ${''}- Some item
        ${''}
        ${''}  | Column 1 | Column 2 |
        ${''}  |-------|-------|
        ${''}  | foo1| bar1|
        ${''}  | foo2 | bar2                  |
        ${''}  | foo3   | bar3    |
      `,
      after: dedent`
        ${''}- An item
        ${''}- Some item
        ${''}
        ${''}  | Column 1 | Column 2 |
        ${''}  |----------|----------|
        ${''}  | foo1     | bar1     |
        ${''}  | foo2     | bar2     |
        ${''}  | foo3     | bar3     |
      `,
    },
    {
      testName: 'Make sure that a blockquote with a list item with a table in it is properly handled and made to be aligned',
      before: dedent`
        > 	- An item
        > 	- Some item
        >
        >  		| Column 1 | Column 2 |
        >  		|-------|-------|
        >  		| foo1| bar1|
        >  		| foo2 | bar2                  |
        >  		| foo3   | bar3    |
      `,
      after: dedent`
        > 	- An item
        > 	- Some item
        >
        >  		| Column 1 | Column 2 |
        >  		|----------|----------|
        >  		| foo1     | bar1     |
        >  		| foo2     | bar2     |
        >  		| foo3     | bar3     |
      `,
    },
    {
      testName: 'Make sure that inline code with double dollar signs in a table cell is kept as it is when the table is aligned',
      before: dedent`
        | \`$$ ... $$\` |     |
        | --- | --- |
        |     |     |
      `,
      after: dedent`
        | \`$$ ... $$\` |   |
        |-------------|---|
        |             |   |
      `,
    },
    {
      testName: 'Make sure that the special replacement patterns of String.replace in a table cell are kept as they are when the table is aligned',
      before: dedent`
        | price in $& | b |
        | --- | --- |
        | a | b |
      `,
      after: dedent`
        | price in $& | b |
        |-------------|---|
        | a           | b |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1682
    {
      testName: 'Make sure that column alignment colons in the separator row stay on their side of the dashes when the table is aligned',
      before: dedent`
        | Left | Centre | Right | Default |
        | :--- | :---: | ---: | --- |
        | A longer value | A longer value | A longer value | A longer value |
        | x | x | x | x |
      `,
      after: dedent`
        | Left           | Centre         | Right          | Default        |
        |:---------------|:--------------:|---------------:|----------------|
        | A longer value | A longer value | A longer value | A longer value |
        | x              | x              | x              | x              |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1682
    {
      testName: 'Make sure that a table with alignment colons in a blockquote and narrow columns keeps valid separator cells',
      before: dedent`
        > | a | b | c |
        > |:-|:-:|-:|
        > | 1 | 2 | 3 |
      `,
      after: dedent`
        > | a | b | c |
        > |:--|:-:|--:|
        > | 1 | 2 | 3 |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1696
    {
      testName: 'Align table columns containing inline math according to their original text width',
      before: dedent`
        | Formula | Description |
        | --- | --- |
        | $x$ | Variable |
        | $y$ | Variable |
      `,
      after: dedent`
        | Formula | Description |
        |---------|-------------|
        | $x$     | Variable    |
        | $y$     | Variable    |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1696
    {
      testName: 'Align table columns containing wiki links according to their original text width',
      before: dedent`
        | Link | Description |
        | --- | --- |
        | [[Test]] | Wiki link |
      `,
      after: dedent`
        | Link     | Description |
        |----------|-------------|
        | [[Test]] | Wiki link   |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1696
    {
      testName: 'Align table columns containing Markdown links according to their original text width',
      before: dedent`
        | Link | Description |
        | --- | --- |
        | [Test](https://example.com) | Markdown link |
      `,
      after: dedent`
        | Link                        | Description   |
        |-----------------------------|---------------|
        | [Test](https://example.com) | Markdown link |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1696
    {
      testName: 'Align multiple tables containing protected content of different lengths',
      before: dedent`
        | Expression | Value |
        | --- | --- |
        | $x$ and $long$ | a |
        | $y$ | b |

        | Link | Value |
        | --- | --- |
        | [[A]] | a |
        | [[Longer]] | b |

        | Link | Value |
        | --- | --- |
        | [A](https://example.com) | a |
        | [Longer](https://example.com) | b |
      `,
      after: dedent`
        | Expression     | Value |
        |----------------|-------|
        | $x$ and $long$ | a     |
        | $y$            | b     |

        | Link       | Value |
        |------------|-------|
        | [[A]]      | a     |
        | [[Longer]] | b     |

        | Link                          | Value |
        |-------------------------------|-------|
        | [A](https://example.com)      | a     |
        | [Longer](https://example.com) | b     |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1696
    {
      testName: 'Already aligned tables containing protected content are left unchanged',
      before: dedent`
        | Formula | Description |
        |---------|-------------|
        | $x$     | Variable    |
        | $y$     | Variable    |

        | Link     | Description |
        |----------|-------------|
        | [[Test]] | Wiki link   |
      `,
      after: dedent`
        | Formula | Description |
        |---------|-------------|
        | $x$     | Variable    |
        | $y$     | Variable    |

        | Link     | Description |
        |----------|-------------|
        | [[Test]] | Wiki link   |
      `,
    },
    // accounts for https://github.com/platers/obsidian-linter/issues/1677
    {
      testName: 'Preserve surrounding document content when a table contains prefix and suffix replacement patterns',
      before: dedent`
        Text before the table.

        \`\`\`javascript
        console.log("Hello");
        \`\`\`

        | Pattern | Value |
        | --- | --- |
        | \`\` $\` \`\` | a |
        | \`$'\` | b |

        Text after the table.
      `,
      after: dedent`
        Text before the table.

        \`\`\`javascript
        console.log("Hello");
        \`\`\`

        | Pattern  | Value |
        |----------|-------|
        | \`\` $\` \`\` | a     |
        | \`$'\`     | b     |

        Text after the table.
      `,
    },
  ],
});

import RemoveLinkSpacing from '../src/rules/remove-link-spacing';
import dedent from 'ts-dedent';
import {ruleTest} from './common';

ruleTest({
  RuleBuilderClass: RemoveLinkSpacing,
  testCases: [
    {
      testName: 'A link in a section the linter was told to leave alone keeps its spacing',
      before: dedent`
        [ trimmed ](path/fileName.md)

        <!-- linter-disable -->
        [ left alone ](path/fileName.md)
        <!-- linter-enable -->
      `,
      after: dedent`
        [trimmed](path/fileName.md)

        <!-- linter-disable -->
        [ left alone ](path/fileName.md)
        <!-- linter-enable -->
      `,
    },
    {
      // accounts for https://github.com/platers/obsidian-linter/issues/236
      testName: 'Link after checkbox is not affected by removing whitespace in links',
      before: dedent`
        - [ ] [Link text](path/fileName.md)
        - [ ] [[fileName]]
      `,
      after: dedent`
        - [ ] [Link text](path/fileName.md)
        - [ ] [[fileName]]
      `,
    },
    {
      // accounts for https://github.com/platers/obsidian-linter/issues/236
      testName: 'Alias with an email in it should not cause an issue',
      before: dedent`
        ---
        title: John & Jane Doe
        aliases: [John & Jane Doe, email@example.xyz, (123) 456-7890]
        cssclass: [table-lines-bright, col-lines, row-lines]
        ---

        # John & Jane Doe

        This stuff doesn't really matter.
      `,
      after: dedent`
        ---
        title: John & Jane Doe
        aliases: [John & Jane Doe, email@example.xyz, (123) 456-7890]
        cssclass: [table-lines-bright, col-lines, row-lines]
        ---

        # John & Jane Doe

        This stuff doesn't really matter.
      `,
    },
    {
      testName: 'Dollar sign patterns in wiki link text are kept as they are',
      before: dedent`
        [[Page| Save $$ now ]]
      `,
      after: dedent`
        [[Page|Save $$ now]]
      `,
    },
    {
      testName: 'A wiki link in a section the linter was told to leave alone keeps its spacing',
      before: dedent`
        [[page| trimmed ]]

        <!-- linter-disable -->
        [[page| left alone ]]
        <!-- linter-enable -->
      `,
      after: dedent`
        [[page|trimmed]]

        <!-- linter-disable -->
        [[page| left alone ]]
        <!-- linter-enable -->
      `,
    },
    {
      testName: 'A wiki link that is also in an ignored section only loses its spacing outside of it',
      before: dedent`
        [ link before it ](path/fileName.md)

        <!-- linter-disable -->
        [[page| same text ]]
        <!-- linter-enable -->

        [[page| same text ]]
      `,
      after: dedent`
        [link before it](path/fileName.md)

        <!-- linter-disable -->
        [[page| same text ]]
        <!-- linter-enable -->

        [[page|same text]]
      `,
    },
    {
      testName: 'A bash conditional that looks like a wiki link keeps its spacing in a code block',
      before: dedent`
        \`\`\`bash
        if [[ $answer =~ ^(y|yes) ]]; then echo ok; fi
        \`\`\`
      `,
      after: dedent`
        \`\`\`bash
        if [[ $answer =~ ^(y|yes) ]]; then echo ok; fi
        \`\`\`
      `,
    },
    {
      testName: 'Wiki link syntax in inline code and math blocks keeps its spacing',
      before: dedent`
        Write \`[[page| text ]]\` to link to a page.

        $$
        [[a| b ]]
        $$
      `,
      after: dedent`
        Write \`[[page| text ]]\` to link to a page.

        $$
        [[a| b ]]
        $$
      `,
    },
    {
      testName: 'Inline code in link text does not stop the spacing around the text from being removed',
      before: dedent`
        [[page| \`code\` ]] and [ \`code\` ](path/fileName.md)
      `,
      after: dedent`
        [[page|\`code\`]] and [\`code\`](path/fileName.md)
      `,
    },
  ],
});


import YamlTitle from '../src/rules/yaml-title';
import dedent from 'ts-dedent';
import {ruleTest} from './common';
import process from 'node:process';

ruleTest({
  RuleBuilderClass: YamlTitle,
  testCases: [
    {
      testName: 'Preserves wikilink brackets inside inline code in the H1',
      before: '# Alpha `[[Bravo]]` Charlie',
      after: '---\ntitle: Alpha `[[Bravo]]` Charlie\n---\n# Alpha `[[Bravo]]` Charlie',
    },
    {
      testName: 'Preserves code literals while converting real links beside and around code',
      before: '# Alpha ``[[Bravo|Alias]] ` [Code](code.md) \\_`` [[Real|Shown]] [a `code` label](target.md)',
      after: '---\ntitle: Alpha ``[[Bravo|Alias]] ` [Code](code.md) \\_`` Shown a `code` label\n---\n# Alpha ``[[Bravo|Alias]] ` [Code](code.md) \\_`` [[Real|Shown]] [a `code` label](target.md)',
    },
    {
      testName: 'Keeps a tag as heading text rather than falling back to the filename',
      before: '# #a',
      after: '---\ntitle: "#a"\n---\n# #a',
      options: {fileName: 'Filename'},
    },
    {
      testName: 'Uses the first visible heading after a fenced code block',
      before: '```\n# Hidden\n```\n# Visible\n# Later',
      after: '---\ntitle: Visible\n---\n```\n# Hidden\n```\n# Visible\n# Later',
    },
    {
      testName: 'Uses the first visible heading after a linter-disable section',
      before: '<!-- linter-disable -->\n# Hidden\n<!-- linter-enable -->\n# Visible\n# Later',
      after: '---\ntitle: Visible\n---\n<!-- linter-disable -->\n# Hidden\n<!-- linter-enable -->\n# Visible\n# Later',
    },
    {
      testName: 'Uses the first normal heading rather than a later heading',
      before: '# First\n# Later',
      after: '---\ntitle: First\n---\n# First\n# Later',
    },
    {
      // The old code produced invalid YAML by copying the masked code block into the title.
      testName: 'Does not use a heading match that crosses into a protected code block',
      before: '#\n```\n```',
      after: '---\ntitle: ""\n---\n#\n```\n```',
      options: {mode: 'first-h1', fileName: 'Filename'},
    },
    {
      testName: 'Keeps unescaped title if possible',
      before: dedent`
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
    },
    {
      testName: 'Escapes title if it contains colon followed by space',
      before: dedent`
        # Hello: world
      `,
      after: dedent`
        ---
        title: "Hello: world"
        ---
        # Hello: world
      `,
    },
    {
      testName: 'Escapes title if it starts with single quote',
      before: dedent`
        # 'Hello world
      `,
      after: dedent`
        ---
        title: "'Hello world"
        ---
        # 'Hello world
      `,
    },
    {
      testName: 'Escapes title if it starts with double quote',
      before: dedent`
        # "Hello world
      `,
      after: dedent`
        ---
        title: '"Hello world'
        ---
        # "Hello world
      `,
    },
    {
      testName: 'Does not insert line breaks for long title',
      before: dedent`
        # Very long title 1234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890
      `,
      after: dedent`
        ---
        title: Very long title 1234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890
        ---
        # Very long title 1234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890
      `,
    },
    { // similar to https://github.com/platers/obsidian-linter/issues/449
      testName: 'Make sure that links in headings are properly copied to the YAML when there is a link prior to the first H1',
      before: dedent`
        [[Link1]]

        # [[Heading]]
      `,
      after: dedent`
        ---
        title: Heading
        ---
        [[Link1]]

        # [[Heading]]
      `,
    },
    { // relates to https://github.com/platers/obsidian-linter/issues/470
      testName: 'Make sure that markdown links in title get converted to text',
      before: dedent`
        ---
        title: This is a [Heading](test heading.md)
        ---
        # This is a [Heading](test heading.md)
      `,
      after: dedent`
        ---
        title: This is a Heading
        ---
        # This is a [Heading](test heading.md)
      `,
    },
    { // relates to https://github.com/platers/obsidian-linter/issues/470
      testName: 'Make sure that wiki links in title get converted to text',
      before: dedent`
        ---
        title: This is a [[Heading]]
        ---
        # This is a [[Heading]]
      `,
      after: dedent`
        ---
        title: This is a Heading
        ---
        # This is a [[Heading]]
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/519
      testName: 'Make sure that the first header is captured even if another header precedes it.',
      before: dedent`
        ### not the title

        # Title
      `,
      after: dedent`
        ---
        title: Title
        ---
        ### not the title

        # Title
      `,
    },
    {
      testName: 'Tag after first header is not considered as a part of the title',
      before: dedent`
        # title
        #tag
      `,
      after: dedent`
        ---
        title: title
        ---
        # title
        #tag
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/604
      testName: 'Make sure that aliased wiki links are properly converted to just the alias in the YAML',
      before: dedent`
        # [[Broken Linter|Broken]] Linter
      `,
      after: dedent`
        ---
        title: Broken Linter
        ---
        # [[Broken Linter|Broken]] Linter
      `,
    },
    {
      testName: 'Escapes title if it starts with exclamation mark',
      before: dedent`
        # !title
      `,
      after: dedent`
        ---
        title: "!title"
        ---
        # !title
      `,
    },
    {
      testName: 'Escapes title if it starts with at sign',
      before: dedent`
        # @title
      `,
      after: dedent`
        ---
        title: "@title"
        ---
        # @title
      `,
    },
    {
      testName: 'Escapes title if it contains hash',
      before: dedent`
        # prefix #title
      `,
      after: dedent`
        ---
        title: "prefix #title"
        ---
        # prefix #title
      `,
    },
    {
      testName: 'Escapes title if it starts with percent',
      before: dedent`
        # %title
      `,
      after: dedent`
        ---
        title: "%title"
        ---
        # %title
      `,
    },
    {
      testName: 'Escapes title if it starts with ampersand',
      before: dedent`
        # &title
      `,
      after: dedent`
        ---
        title: "&title"
        ---
        # &title
      `,
    },
    {
      testName: 'Escapes title if it starts with asterisk',
      before: dedent`
        # *title
      `,
      after: dedent`
        ---
        title: "*title"
        ---
        # *title
      `,
    },
    {
      testName: 'Escapes title if it starts with hyphen followed by space',
      before: dedent`
        # - title
      `,
      after: dedent`
        ---
        title: "- title"
        ---
        # - title
      `,
    },
    {
      testName: 'Escapes title if it starts with left square bracket',
      before: dedent`
        # [title
      `,
      after: dedent`
        ---
        title: "[title"
        ---
        # [title
      `,
    },
    {
      testName: 'Escapes title if it starts with right square bracket',
      before: dedent`
        # ]title
      `,
      after: dedent`
        ---
        title: "]title"
        ---
        # ]title
      `,
    },
    {
      testName: 'Escapes title if it starts with left curly bracket',
      before: dedent`
        # {title
      `,
      after: dedent`
        ---
        title: "{title"
        ---
        # {title
      `,
    },
    {
      testName: 'Escapes title if it starts with right curly bracket',
      before: dedent`
        # }title
      `,
      after: dedent`
        ---
        title: "}title"
        ---
        # }title
      `,
    },
    {
      testName: 'Escapes title if it starts with vertical bar',
      before: dedent`
        # |title
      `,
      after: dedent`
        ---
        title: "|title"
        ---
        # |title
      `,
    },
    {
      testName: 'Escapes title if it starts with greater-than sign',
      before: dedent`
        # >title
      `,
      after: dedent`
        ---
        title: ">title"
        ---
        # >title
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/941
      testName: 'Escapes title if it has a hashtag in it that is not escaped and make sure that the link is properly parsed when it has a hashtag in it',
      before: dedent`
        # [test #1](github.com/platers/obsidian-linter)
      `,
      after: dedent`
        ---
        title: "test #1"
        ---
        # [test #1](github.com/platers/obsidian-linter)
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/941
      testName: 'Escapes title if it has a hashtag in it that is not escaped',
      before: dedent`
        # test #2
      `,
      after: dedent`
        ---
        title: "test #2"
        ---
        # test #2
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/941
      testName: 'Properly gets simple link text out and put in the title',
      before: dedent`
        # [test 3](github.com/platers/obsidian-linter)
      `,
      after: dedent`
        ---
        title: test 3
        ---
        # [test 3](github.com/platers/obsidian-linter)
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/941
      testName: 'Make sure that pulling out an escaped hashtag in link text works properly',
      before: dedent`
        # [test \#4](github.com/platers/obsidian-linter)
      `,
      after: dedent`
        ---
        title: "test \#4"
        ---
        # [test \#4](github.com/platers/obsidian-linter)
      `,
    },
    {
      testName: 'Only matches and replaces the correct title key, not similar keys',
      before: dedent`
        ---
        title2: ShouldNotChange
        title: ShouldChange
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title2: ShouldNotChange
        title: Hello world
        ---
        # Hello world
      `,
    },
    {
      testName: 'Preserve existing title: leaves a title that already has a value alone',
      before: dedent`
        ---
        title: My own title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: My own title
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a quoted title that already has a value alone',
      before: dedent`
        ---
        title: "My own: title"
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: "My own: title"
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a multi-line title alone',
      before: dedent`
        ---
        title: >
          My own title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: >
          My own title
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key that has no value',
      before: dedent`
        ---
        title:
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key whose value is only whitespace',
      before: '---\ntitle:   \n---\n# Hello world',
      after: '---\ntitle: Hello world\n---\n# Hello world',
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key whose value is an empty double quoted string',
      before: dedent`
        ---
        title: ""
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key whose value is an empty single quoted string',
      before: dedent`
        ---
        title: ''
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: adds the title key when the frontmatter does not have one',
      before: dedent`
        ---
        tags: test
        ---
        # Hello world
      `,
      after: dedent`
        ---
        tags: test
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: a nested key of the same name does not count as the title',
      before: dedent`
        ---
        book:
          title: Some book
        ---
        # Hello world
      `,
      after: dedent`
        ---
        book:
          title: Some book
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: uses the configured title key',
      before: dedent`
        ---
        name: My own title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        name: My own title
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, titleKey: 'name', fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a title continued on the next line alone',
      before: dedent`
        ---
        title:
          A title on the following line
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title:
          A title on the following line
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a literal block scalar title alone',
      before: dedent`
        ---
        title: |
          A block scalar title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: |
          A block scalar title
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: an empty nested key of the same name does not hide a filled title',
      before: dedent`
        ---
        metadata:
          title:
        title: A title chosen by hand
        ---
        # Hello world
      `,
      after: dedent`
        ---
        metadata:
          title:
        title: A title chosen by hand
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: a filled nested key of the same name does not hide an empty title',
      before: dedent`
        ---
        metadata:
          title: Some unrelated nested text
        title:
        ---
        # Hello world
      `,
      after: dedent`
        ---
        metadata:
          title: Some unrelated nested text
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a title under a double-quoted key alone and adds no second key',
      before: dedent`
        ---
        "title": My own title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        "title": My own title
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a title under a single-quoted key alone and adds no second key',
      before: dedent`
        ---
        'title': My own title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        'title': My own title
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key whose value is a tilde null',
      before: dedent`
        ---
        title: ~
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key whose value is a null keyword',
      before: dedent`
        ---
        title: null
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: fills in a title key whose value is a value that is only a comment',
      before: dedent`
        ---
        title: # to do
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title: leaves a title followed by a comment alone',
      before: dedent`
        ---
        title: My own title # a comment
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: My own title # a comment
        ---
        # Hello world
      `,
      options: {preserveExistingTitle: true, fileName: 'Filename'},
    },
    {
      testName: 'Preserve existing title off: an existing title is still replaced',
      before: dedent`
        ---
        title: My own title
        ---
        # Hello world
      `,
      after: dedent`
        ---
        title: Hello world
        ---
        # Hello world
      `,
      options: {fileName: 'Filename'},
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1428
      testName: 'Unescapes H1 markdown special characters',
      before: dedent`
        # Escape \\[\\_\\]
      `,
      after: dedent`
        ---
        title: Escape [_]
        ---
        # Escape \\[\\_\\]
      `,
    },
  ],
});

describe('yaml-title', () => {
  it('should not show warning for invalid YAML string', () => {
    const emitWarningSpy = jest
      .spyOn(process, 'emitWarning')
      .mockImplementation(() => {});

    YamlTitle.getRule().apply('# !wrong-yaml-string');

    expect(emitWarningSpy).not.toHaveBeenCalled();
  });
});

import CapitalizeHeadings from '../src/rules/capitalize-headings';
import dedent from 'ts-dedent';
import { ruleTest } from './common';

ruleTest({
  RuleBuilderClass: CapitalizeHeadings,
  testCases: [
    {
      testName: 'Leaves headings inside fenced code alone',
      before: '```\n# inside heading\n```\n# outside heading',
      after: '```\n# inside heading\n```\n# Outside Heading',
    },
    {
      testName: 'Leaves headings inside disabled sections alone',
      before: '<!-- linter-disable -->\n# inside heading\n<!-- linter-enable -->\n\n# outside heading',
      after: '<!-- linter-disable -->\n# inside heading\n<!-- linter-enable -->\n\n# Outside Heading',
    },
    {
      testName: 'Uppercases heading text without changing ignored constructs or expanding their casing',
      before: '# straße `mixed ß` [[mixed]] [mixed](url) #mixed',
      after: '# STRASSE `mixed ß` [[mixed]] [MIXED](url) #mixed',
      options: { style: 'ALL CAPS' },
    },
    {
      testName: 'Leaves backticks spanning a heading and the following line unchanged',
      before: '# `mixed\ncase`  the heading',
      after: '# `mixed\ncase`  the heading',
    },
    {
      testName: 'Ignores not words',
      before: dedent`
        # h1
        ## a c++ lan
        ## this is a sentence.
        ## I can't do this
        ## comma, comma, comma
        ## 1.1 the Header
        ## état
        ## this état
      `,
      after: dedent`
        # H1
        ## A c++ Lan
        ## This is a Sentence.
        ## I Can't Do This
        ## Comma, Comma, Comma
        ## 1.1 The Header
        ## État
        ## This État
      `,
      options: {
        style: 'Title Case',
      },
    },
    {
      testName: 'Ignores tags',
      before: dedent`
        #tag not line
      `,
      after: dedent`
        #tag not line
      `,
      options: {
        style: 'Title Case',
      },
    },
    {
      testName: 'Can capitalize only first letter',
      before: dedent`
        # this Is A Heading
      `,
      after: dedent`
        # This is a heading
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: false,
      },
    },
    {
      testName: 'Can capitalize only first letter that is a - Z',
      before: dedent`
        # 1. heading attempt
        # 1 John
      `,
      after: dedent`
        # 1. Heading attempt
        # 1 John
      `,
      options: {
        style: 'First letter',
      },
    },
    {
      testName: 'Can capitalize to all caps',
      before: dedent`
        # this Is A Heading
      `,
      after: dedent`
        # THIS IS A HEADING
      `,
      options: {
        style: 'ALL CAPS',
      },
    },
    {
      testName: 'Link in heading is still present with first letter capitalization rules on',
      before: dedent`
        # Heading [[docker]]
        # Heading [docker](docker)
        # Heading ![docker](docker)
      `,
      after: dedent`
        # Heading [[docker]]
        # Heading [docker](docker)
        # Heading ![docker](docker)
      `,
      options: {
        style: 'First letter',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/321
      testName: 'Make sure non-english letters get capitalized when they are the first letter and the rule is set to capitalize the first letter',
      before: dedent`
        # état
      `,
      after: dedent`
        # État
      `,
      options: {
        style: 'First letter',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/484
      testName: 'Make sure that first letter to be capitalized by `First Letter` is preceded by a space or tab',
      before: dedent`
        ### 1.0.0-b.4
        ### b
        # 1.0-b this is a heading
      `,
      after: dedent`
        ### 1.0.0-b.4
        ### B
        # 1.0-b This is a heading
      `,
      options: {
        style: 'First letter',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/518
      testName: `Make sure that 'I' is capitalized by default when First Letter is the style of the header `,
      before: dedent`
        ### It Is I
      `,
      after: dedent`
        ### It is I
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: false,
      },
    },
    {
      testName: `Make sure that 'First Letter' ignores cased words just because they are cased when ignore cased words is enabled`,
      before: dedent`
        ### This Header is Cased
      `,
      after: dedent`
        ### This Header is Cased
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: true,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/537
      testName: `Make sure that a heading with dollar signs does not have any added to it`,
      before: dedent`
        # Headline $LR(0)$ Set
      `,
      after: dedent`
        # Headline $LR(0)$ Set
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: true,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/601
      testName: `Make sure that if the 1st word has a number in it, it will still be considered to be a word and have its first letter capitalized`,
      before: dedent`
        # EC2 instance
        ## EC2 lab05 load balancer
        ### lab07 bread maker
      `,
      after: dedent`
        # EC2 instance
        ## EC2 lab05 load balancer
        ### Lab07 bread maker
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: true,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/921
      testName: `Make sure that a header with inline code is properly ignored for capitalization`,
      before: dedent`
        ## \`= durationformat(date(this.day) - date(2023-10-06),"dd")\` th days passed since the Black Shabbat
      `,
      after: dedent`
        ## \`= durationformat(date(this.day) - date(2023-10-06),"dd")\` TH DAYS PASSED SINCE THE BLACK SHABBAT
      `,
      options: {
        style: 'ALL CAPS',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1148
      testName: `Make sure that a header with a dash or single quote as an entry before the first letter get skipped as the first letter`,
      before: dedent`
        # 135 - a Letter Arrived
        # 135 ' a Letter Arrived
      `,
      after: dedent`
        # 135 - A Letter Arrived
        # 135 ' A Letter Arrived
      `,
      options: {
        style: 'First letter',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/619
      testName: `When a word starts with a character in the list of startingWordIgnoreCharacters, then the second character should be capitalized instead of the first in that word`,
      before: dedent`
        # 1. "when there is a bug"
        # 1. 'when there is a bug'
        # 1. (when there is a bug)
      `,
      after: dedent`
        # 1. "When there is a bug"
        # 1. 'When there is a bug'
        # 1. (When there is a bug)
      `,
      options: {
        style: 'First letter',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1544
      testName: 'Make sure words following a word with a starting character from startingWordIgnoreCharacters are not incorrectly capitalized on the second character',
      before: dedent`
        # Long Way (Known good)
        # 'twas the night before christmas
        # (Here's a heading with nested "ignored characters")
      `,
      after: dedent`
        # Long Way (Known Good)
        # 'Twas the Night before Christmas
        # (Here's a Heading with Nested "Ignored Characters")
      `,
      options: {
        style: 'Title Case',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1531
      testName: 'Make sure that blank headers are left alone when capitalize headings runs since there is nothing for the logic to do',
      before: dedent`
        #${' '}
      `,
      after: dedent`
        #${' '}
      `,
      options: {
        style: 'Title Case',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1117
      testName: 'Capitalizes link display text with ALL CAPS while preserving link destinations, bare wiki links, embeds, and inline code',
      before: dedent`
        # hello [world](https://example.com)
        # hello [the world](https://example.com/path) and [again](https://example.org/Path_(1))
        # hello [[my-page|my world]] and [[bare-page]]
        # hello ![[image.png]] ![[image.png|caption]] ![alt text](img.png)
        # hello [\`code\` world](https://example.com) [[page|\`code\` alias]]
        # straße [straße](https://example.com/straße) [[page|straße]]
        # [[1] hello](https://example.com) and [hello \\[world\\]](https://example.com)
      `,
      after: dedent`
        # HELLO [WORLD](https://example.com)
        # HELLO [THE WORLD](https://example.com/path) AND [AGAIN](https://example.org/Path_(1))
        # HELLO [[my-page|MY WORLD]] AND [[bare-page]]
        # HELLO ![[image.png]] ![[image.png|caption]] ![alt text](img.png)
        # HELLO [\`code\` WORLD](https://example.com) [[page|\`code\` ALIAS]]
        # STRASSE [STRASSE](https://example.com/straße) [[page|STRASSE]]
        # [[1] HELLO](https://example.com) AND [HELLO \\[WORLD\\]](https://example.com)
      `,
      options: {
        style: 'ALL CAPS',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1117
      testName: 'Capitalizes link display text with Title Case while preserving link targets, embeds, and suffixes',
      before: dedent`
        # hello [world](https://example.com)
        # [the world](https://example.com) of [the rings](https://example.org)
        # hello [[my-page|the world]] and [[my-page|iPhone app]]
        # [[my-page|the world]] of [[other-page]]
        # [[Book]] of the world
        # ![[image.png|caption]] hello ![alt text](my image.png) [world](my page.md)
        # [[note|cat]]s and [link](https://example.com)'s guide
      `,
      after: dedent`
        # Hello [World](https://example.com)
        # [The World](https://example.com) of [the Rings](https://example.org)
        # Hello [[my-page|the World]] and [[my-page|iPhone App]]
        # [[my-page|The World]] of [[other-page]]
        # [[Book]] of the World
        # ![[image.png|caption]] Hello ![alt text](my image.png) [World](my page.md)
        # [[note|Cat]]s and [Link](https://example.com)'s Guide
      `,
      options: {
        style: 'Title Case',
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1117
      testName: 'Capitalizes first letter in link display text when ignore cased words is enabled',
      before: dedent`
        # [hello](https://example.com) world
        # [hello world](https://example.com) Again
        # [[page|hello world]] again
        # [[docker]] world
        # [[2024-01-01]] world
        # 1. [hello](https://example.com) world
        # ![[image.png]] hello world
        # ![alt text](img.png) hello world
        # [![alt](img.png) hello](https://example.com) world
      `,
      after: dedent`
        # [Hello](https://example.com) world
        # [Hello world](https://example.com) Again
        # [[page|Hello world]] again
        # [[docker]] world
        # [[2024-01-01]] World
        # 1. [Hello](https://example.com) world
        # ![[image.png]] Hello world
        # ![alt text](img.png) Hello world
        # [![alt](img.png) Hello](https://example.com) world
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: true,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1117
      testName: 'Capitalizes first letter and lowercases subsequent words across regular text and link display text when ignore cased words is disabled',
      before: dedent`
        # [hello World](https://example.com) Again
        # hello [World](https://example.com) And [[page|Another World]]
        # [[page|hello World]] And [iPhone Case](https://example.com)
        # [[Docker]] World
      `,
      after: dedent`
        # [Hello world](https://example.com) again
        # Hello [world](https://example.com) and [[page|another world]]
        # [[page|Hello world]] and [iPhone case](https://example.com)
        # [[Docker]] world
      `,
      options: {
        style: 'First letter',
        ignoreCasedWords: false,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1117
      testName: 'Handles escaped brackets and complex link destinations in headings',
      before: dedent`
        # [hello \\[world\\]](https://example.com) and [foo \\] baz](https://example.com)
        # [hello](https://en.wikipedia.org/wiki/Markdown_(markup_language)) and [world](<my (page).md>)
        # [hello](https://example.com "title with ) paren") and [world](notes '26.md)
        # \\[not\\](https://example.com) \\\\[real link](https://example.com)
        # [[1] hello](https://example.com) and [world](a < b) and [[|not a wiki link]]
      `,
      after: dedent`
        # [Hello \\[world\\]](https://example.com) and [Foo \\] Baz](https://example.com)
        # [Hello](https://en.wikipedia.org/wiki/Markdown_(markup_language)) and [World](<my (page).md>)
        # [Hello](https://example.com "title with ) paren") and [World](notes '26.md)
        # \\[not\\](https://example.com) \\\\[Real Link](https://example.com)
        # [[1] Hello](https://example.com) and [World](a < b) and [[|not a Wiki link]]
      `,
      options: {
        style: 'Title Case',
      },
    },
  ],
});

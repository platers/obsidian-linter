import TwoSpacesBetweenLinesWithContent from '../src/rules/two-spaces-between-lines-with-content';
import dedent from 'ts-dedent';
import {ruleTest} from './common';
import {LineBreakIndicators} from '../src/utils/mdast';

ruleTest({
  RuleBuilderClass: TwoSpacesBetweenLinesWithContent,
  testCases: [
    {
      testName: 'Leaves line endings inside fenced code alone',
      before: '```\nInside one\nInside two\n```\n\nOutside one\nOutside two',
      after: '```\nInside one\nInside two\n```\n\nOutside one  \nOutside two',
    },
    {
      testName: 'Leaves line endings inside disabled sections alone',
      before: '<!-- linter-disable -->\nInside one\nInside two\n<!-- linter-enable -->\n\nOutside one\nOutside two',
      after: '<!-- linter-disable -->\nInside one\nInside two\n<!-- linter-enable -->\n\nOutside one  \nOutside two',
    },
    {
      testName: 'Make sure obsidian multiline comments are not affected',
      before: dedent`
        Here is some inline comments: %%You can't see this text%% (Can't see it)
        ${''}
        Here is a block comment:
        %%
        It can span
        multiple lines
        %%
      `,
      after: dedent`
        Here is some inline comments: %%You can't see this text%% (Can't see it)
        ${''}
        Here is a block comment:  ${''}
        %%
        It can span
        multiple lines
        %%
      `,
    },
    {
      // accounts for https://github.com/platers/obsidian-linter/issues/300
      testName: 'Make sure obsidian multiline comments with single line comment prior is not affected',
      before: dedent`
        %% fold %%
        ${''}
        ## R
        ${''}
        %%
        HW:: --
        T:: 0
        %%
        ${''}
        # A %% fold %%
        ${''}
        ## R
        ${''}
        %%
        HW:: --
        T:: 0
        %%
        ${''}
        # A %% fold %% nocomment
        ${''}
        ## R
        ${''}
        %%
        HW:: --
        T:: 0
        %%
      `,
      after: dedent`
        %% fold %%
        ${''}
        ## R
        ${''}
        %%
        HW:: --
        T:: 0
        %%
        ${''}
        # A %% fold %%
        ${''}
        ## R
        ${''}
        %%
        HW:: --
        T:: 0
        %%
        ${''}
        # A %% fold %% nocomment
        ${''}
        ## R
        ${''}
        %%
        HW:: --
        T:: 0
        %%
      `,
    },
    {
      testName: 'Make sure that using a line break indicator of `<br>` replaces the other line break endings properly',
      before: dedent`
        Here is some text${'  '}
        Here is some more text\\
        Here is yet some more text<br>
        Even more text<br/>
        Once more...
      `,
      after: dedent`
        Here is some text<br>
        Here is some more text<br>
        Here is yet some more text<br>
        Even more text<br>
        Once more...
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.LineBreakHtmlNotXml,
      },
    },
    {
      testName: 'Make sure that using a line break indicator of `<br/>` replaces the other line break endings properly',
      before: dedent`
        Here is some text${'  '}
        Here is some more text\\
        Here is yet some more text<br>
        Even more text<br/>
        Once more...
      `,
      after: dedent`
        Here is some text<br/>
        Here is some more text<br/>
        Here is yet some more text<br/>
        Even more text<br/>
        Once more...
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.LineBreakHtml,
      },
    },
    {
      testName: 'Make sure that using a line break indicator of `\\` replaces the other line break endings properly',
      before: dedent`
        Here is some text${'  '}
        Here is some more text\\
        Here is yet some more text<br>
        Even more text<br/>
        Once more...
      `,
      after: dedent`
        Here is some text\\
        Here is some more text\\
        Here is yet some more text\\
        Even more text\\
        Once more...
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.Backslash,
      },
    },
    {
      testName: 'Make sure that using a line break indicator of `  ` replaces the other line break endings properly',
      before: dedent`
        Here is some text${'  '}
        Here is some more text\\
        Here is yet some more text<br>
        Even more text<br/>
        Once more...
      `,
      after: dedent`
        Here is some text${'  '}
        Here is some more text${'  '}
        Here is yet some more text${'  '}
        Even more text${'  '}
        Once more...
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.TwoSpaces,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1243
      testName: 'Make sure that a callout does not erroneously get its callout indicator line updated.',
      before: dedent`
        > [!NOTE]
        > Callout!
        > Callout2!
      `,
      after: dedent`
        > [!NOTE]
        > Callout!\\
        > Callout2!
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.Backslash,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1243
      testName: 'Make sure that a nested callout does not erroneously get its callout indicator line updated.',
      before: dedent`
        > Something
        > > [!NOTE]
        > > Callout!
        > > Callout2!
      `,
      after: dedent`
        > Something
        > > [!NOTE]
        > > Callout!\\
        > > Callout2!
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.Backslash,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Adds line break when a paragraph begins with an HTML comment',
      before: dedent`
        <!-- Camera-Rotation/ -->
        <!-- Introduction to different setups -->For experiments examining the influence of rotational offsets of the camera relative to the \\acr{CPL}/\\acr{IDP}/\\acr{IDD}, @tbl-gt-table-table_camera_tilts_GFA-v4 state the modified parameters and their experimental groups.
        The declared distances are relative to the center of the \\acr{CPL}/\\acr{IDP}/\\acr{IDD}/camera-lens, and to the bottom-left corner of the photo-box. Where applicable, the orientation of a non-symmetrical object is listed. The dimensions of the photo-box are listed in @tbl-report-methods-general-baseline-setup-parameters.
      `,
      after: dedent`
        <!-- Camera-Rotation/ -->
        <!-- Introduction to different setups -->For experiments examining the influence of rotational offsets of the camera relative to the \\acr{CPL}/\\acr{IDP}/\\acr{IDD}, @tbl-gt-table-table_camera_tilts_GFA-v4 state the modified parameters and their experimental groups.  ${''}
        The declared distances are relative to the center of the \\acr{CPL}/\\acr{IDP}/\\acr{IDD}/camera-lens, and to the bottom-left corner of the photo-box. Where applicable, the orientation of a non-symmetrical object is listed. The dimensions of the photo-box are listed in @tbl-report-methods-general-baseline-setup-parameters.
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Handles consecutive lines and continuation lines beginning with HTML comments',
      before: dedent`
        <!-- first -->First line
        <!-- second -->Second line
        ${''}
        Normal first line
        <!-- second -->Second line
        Third line
      `,
      after: dedent`
        <!-- first -->First line  ${''}
        <!-- second -->Second line
        ${''}
        Normal first line  ${''}
        <!-- second -->Second line  ${''}
        Third line
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Handles multiple, empty, indented, and Unicode HTML comments while ignoring comment-only or unclosed lines',
      before: dedent`
        <!-- a --> <!-- b -->
        <!-- c --><!-- d -->First line
        Second line
        ${''}
        <!-->Empty comment line 1
        Line 2
        ${''}
        <!--->Empty comment with dash line 1
        Line 2
        ${''}
          <!-- indented -->Line 1
        Line 2
        ${''}
        <!-- 🚀 Überprüfung -->Unicode line 1
        Unicode line 2
        ${''}
        First line
        <!-- standalone comment -->
        Second line
        ${''}
        <!-- unclosed comment
        Line 1
        Line 2
      `,
      after: dedent`
        <!-- a --> <!-- b -->
        <!-- c --><!-- d -->First line  ${''}
        Second line
        ${''}
        <!-->Empty comment line 1  ${''}
        Line 2
        ${''}
        <!--->Empty comment with dash line 1  ${''}
        Line 2
        ${''}
          <!-- indented -->Line 1  ${''}
        Line 2
        ${''}
        <!-- 🚀 Überprüfung -->Unicode line 1  ${''}
        Unicode line 2
        ${''}
        First line
        <!-- standalone comment -->
        Second line
        ${''}
        <!-- unclosed comment
        Line 1
        Line 2
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Handles multi-line HTML comments ending on a content line without editing inside the comment',
      before: dedent`
        Before
        <!-- multi
        line comment -->First line
        Second line
        ${''}
        <!-- multi
        line only -->
        First line
        Second line
        ${''}
        > <!-- multi
        >     comment -->Quoted line 1
        > Quoted line 2
        ${''}
        - <!-- multi
          comment -->List line 1
          List line 2
      `,
      after: dedent`
        Before
        <!-- multi
        line comment -->First line  ${''}
        Second line
        ${''}
        <!-- multi
        line only -->
        First line  ${''}
        Second line
        ${''}
        > <!-- multi
        >     comment -->Quoted line 1  ${''}
        > Quoted line 2
        ${''}
        - <!-- multi
          comment -->List line 1  ${''}
          List line 2
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Handles HTML comment-prefixed paragraphs inside blockquotes, callouts, and list items',
      before: dedent`
        > <!-- comment -->Quoted line 1
        > Quoted line 2
        ${''}
        > [!NOTE]
        > <!-- comment -->Callout line 1
        > Callout line 2
        ${''}
        > [!NOTE]
        > <!-- comment -->Single callout line
        ${''}
        - <!-- comment -->List item line 1
          List item line 2
      `,
      after: dedent`
        > <!-- comment -->Quoted line 1  ${''}
        > Quoted line 2
        ${''}
        > [!NOTE]
        > <!-- comment -->Callout line 1  ${''}
        > Callout line 2
        ${''}
        > [!NOTE]
        > <!-- comment -->Single callout line
        ${''}
        - <!-- comment -->List item line 1  ${''}
          List item line 2
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Replaces existing line break indicators on HTML comment-prefixed lines',
      before: dedent`
        <!-- comment -->First line<br>
        Second line
      `,
      after: dedent`
        <!-- comment -->First line  ${''}
        Second line
      `,
      options: {
        lineBreakIndicator: LineBreakIndicators.TwoSpaces,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Does not add line breaks before non-paragraph blocks, inside HTML blocks, or inside disabled sections',
      before: dedent`
        <!-- comment -->Line before heading
        # Heading
        ${''}
        <!-- comment -->Line before list
        - item
        ${''}
        <!-- linter-disable -->
        <!-- comment -->Disabled line 1
        Disabled line 2
        <!-- linter-enable -->
        ${''}
        <div>
        <!-- comment -->Inside html block
        Still inside html block
        </div>
      `,
      after: dedent`
        <!-- comment -->Line before heading
        # Heading
        ${''}
        <!-- comment -->Line before list
        - item
        ${''}
        <!-- linter-disable -->
        <!-- comment -->Disabled line 1
        Disabled line 2
        <!-- linter-enable -->
        ${''}
        <div>
        <!-- comment -->Inside html block
        Still inside html block
        </div>
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Does not treat `>` inside a multi-line HTML comment as an enclosing blockquote marker',
      before: dedent`
        <!-- multi
        > -->First line
        > Real blockquote line
        ${''}
        <!-- multi
        > -->First line
        Second line
        ${''}
        > <!-- multi
        > > -->First line
        > > Nested blockquote line
      `,
      after: dedent`
        <!-- multi
        > -->First line
        > Real blockquote line
        ${''}
        <!-- multi
        > -->First line  ${''}
        Second line
        ${''}
        > <!-- multi
        > > -->First line
        > > Nested blockquote line
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Handles multi-line HTML comments in nested list, blockquote, and footnote containers',
      before: dedent`
        10. > <!-- multi
            > comment -->Quoted line 1
            > Quoted line 2
        ${''}
        10. <!-- multi
            middle
            comment -->List line 1
            List line 2
        ${''}
          - <!-- multi
            middle
            comment -->Nested list line 1
            Nested list line 2
        ${''}
        * <!--
          -->Star item line 1
          Star item line 2
        ${''}
        [^1]: <!-- multi
            comment -->Footnote line 1
            Footnote line 2
      `,
      after: dedent`
        10. > <!-- multi
            > comment -->Quoted line 1  ${''}
            > Quoted line 2
        ${''}
        10. <!-- multi
            middle
            comment -->List line 1  ${''}
            List line 2
        ${''}
          - <!-- multi
            middle
            comment -->Nested list line 1  ${''}
            Nested list line 2
        ${''}
        * <!--
          -->Star item line 1  ${''}
          Star item line 2
        ${''}
        [^1]: <!-- multi
            comment -->Footnote line 1  ${''}
            Footnote line 2
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1238
      testName: 'Handles inline multi-line linter-disable ranges after a leading HTML comment',
      before: dedent`
        <!-- comment -->First line <!-- linter-disable -->ignored
        still ignored<!-- linter-enable --> tail
        Third line
        ${''}
        <!-- comment --> <!-- linter-disable -->Disabled 1
        Disabled 2<!-- linter-enable -->
        Outside
      `,
      after: dedent`
        <!-- comment -->First line <!-- linter-disable -->ignored
        still ignored<!-- linter-enable --> tail  ${''}
        Third line
        ${''}
        <!-- comment --> <!-- linter-disable -->Disabled 1
        Disabled 2<!-- linter-enable -->
        Outside
      `,
    },
  ],
});

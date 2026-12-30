import MoveFootnotesToTheBottom from '../src/rules/move-footnotes-to-the-bottom';
import dedent from 'ts-dedent';
import {ruleTest} from './common';

ruleTest({
  RuleBuilderClass: MoveFootnotesToTheBottom,
  testCases: [
    {
      testName: 'A footnote definition inside a fenced code block is not moved',
      before: '[^hidden]\n\n```\n[^hidden]: code\n```\n\nAfter',
      after: '[^hidden]\n\n```\n[^hidden]: code\n```\n\nAfter',
    },
    {
      testName: 'A duplicate footnote key inside a code block does not count as a definition',
      before: '[^a]\n\n```\n[^a]: hidden\n```\n\n[^a]: visible\n\nAfter',
      after: '[^a]\n\n```\n[^a]: hidden\n```\n\nAfter\n\n[^a]: visible',
    },
    {
      testName: 'Backward reference discovery continues past inline code',
      before: '[^a] [^b] `[^a]`\n\n[^b]: second\n[^a]: first',
      after: '[^a] [^b] `[^a]`\n\n[^a]: first\n[^b]: second',
    },
    {
      testName: 'Interspersed definitions do not shift protected reference discovery',
      before: '[^a]\n\n[^a]: first\n\n```\n[^b]\n```\n\n[^b]\n\n[^b]: second\n\nAfter',
      after: '[^a]\n\n```\n[^b]\n```\n\n[^b]\n\nAfter\n\n[^a]: first\n[^b]: second',
    },
    {
      testName: 'Simple case',
      before: dedent`
        This has a footnote reference at the end [^alpha]
        [^alpha]: bravo and charlie.
        ${''}
        Line
      `,
      after: dedent`
        This has a footnote reference at the end [^alpha]
        Line
        ${''}
        [^alpha]: bravo and charlie.
      `,
    },
    {
      testName: 'Multiline footnotes',
      before: dedent`
        lora ipsala [^note] dolores.
        ${''}
        [^note]: This is not right
        ${''}
            - because the footnote takes more than one paragraph.
            - and linter does only move the first line.
        ${''}
            but not the rest of it
        ${''}
            it will mess up every multiline note instantly
        ${''}
        this is not cool
      `,
      after: dedent`
        lora ipsala [^note] dolores.
        ${''}
        this is not cool
        ${''}
        [^note]: This is not right
        ${''}
            - because the footnote takes more than one paragraph.
            - and linter does only move the first line.
        ${''}
            but not the rest of it
        ${''}
            it will mess up every multiline note instantly
      `,
    },
    {
      testName: 'Long Document with multiple consecutive footnotes',
      before: dedent`
        # Part 1
        Graece insolens eloquentiam te mea, te novum possit eam. In pri reque accumsan, quidam noster interpretaris in est.[^1] Sale populo petentium vel eu, eam in alii novum voluptatum, te lorem postulant has.[^2] . In pri reque accumsan, quidam noster interpretaris in est.[^3] Graece insolens eloquentiam te mea, te novum possit eam. In pri reque accumsan, quidam noster interpretaris in est.[^4] Sale populo petentium vel eu, eam in alii novum voluptatum, te lorem postulant has.[^5]
        ${''}
        [^1]: See @JIPPChristKingPaul2015, 50.
        [^2]: Jipp in -@JIPPChristKingPaul2015, 45, says, “Sale populo petentium vel eu, eam in alii novum voluptatum, te lorem postulant has”.
        [^3]: This is from Journal article --@gaventaLouisMartynGalatians2000, 99.
        [^4]: Lorem ipsum dolor sit amet, cibo eripuit consulatu at vim. No quando animal eam, ea timeam ancillae incorrupte usu. Graece insolens eloquentiam te mea, te novum possit eam. In pri reque accumsan, quidam noster interpretaris in es. See @WANRomansIntroductionStudy2021, 45.
        [^5]: See @johnsonTransformationMindMoral2003, 215.
        ${''}
        No hendrerit efficiendi eam. Vim ne ferri populo voluptatum, et usu laboramus scribentur, per illud inermis consetetur id.[^a]
        ${''}
        Eu graeco blandit instructior pro, ut vidisse mediocrem qui. Ex ferri melius evertitur qui. At nec eripuit legimus.[^b] Ut meis solum recusabo eos, usu in[^c] assueverit eloquentiam, has facilis scribentur ea. No hendrerit efficiendi eam. Vim ne ferri populo voluptatum, et usu laboramus scribentur, per illud inermis consetetur id.[^d]
        ${''}
        [^a]: Footnote 1.
        [^b]: Footnote 2.
        [^c]: Wright in -@wrightPaulFreshPerspective2005 says, “Modo omnes neglegentur cu vel.”
        [^d]: Abraham in -@abrahamPostcolonialTheologies2015, says, “Ei eos deleniti electram. Prima prompta partiendo ius ne.”
        ${''}
        # Part 3
        In has assum falli habemus, timeam apeirian forensibus nam no, mutat facer antiopam in pri. Mel et vocent scribentur.[^11]
        ${''}
        > In has assum falli habemus, timeam apeirian forensibus nam no, mutat facer antiopam in pri. Te sea stet deserunt, vel tritani eligendi platonem ut, sea ea fugit iriure. Usu at elaboraret scriptorem signiferumque, cetero reprimique est cu. Ei eos deleniti electram. Prima prompta partiendo ius ne. Modo omnes neglegentur cu vel, nisl illum vel ex. Mel et vocent scribentur.[^21]
        ${''}
        Prima prompta partiendo ius ne. Modo omnes neglegentur cu vel, nisl illum vel ex. Mel et vocent scribentur.[^31]
        ${''}
        Prima prompta partiendo ius ne. Modo omnes neglegentur cu vel, nisl illum vel ex. Mel et vocent scribentur.[^41]
        ${''}
        [^11]: See @JIPPMessianicTheologyNew2020
        [^21]: See @jippDivineVisitationsHospitality2013. Dunn in @dunnRomans181988, says, “Mel et vocent scribentur.”
        [^31]: Abraham in -@abrahamPostcolonialTheologies2015, says, “Ei eos deleniti electram. Prima prompta partiendo ius ne.”
        [^41]: Wright in -@wrightPaulFreshPerspective2005 says, “Modo omnes neglegentur cu vel.”
      `,
      after: dedent`
        # Part 1
        Graece insolens eloquentiam te mea, te novum possit eam. In pri reque accumsan, quidam noster interpretaris in est.[^1] Sale populo petentium vel eu, eam in alii novum voluptatum, te lorem postulant has.[^2] . In pri reque accumsan, quidam noster interpretaris in est.[^3] Graece insolens eloquentiam te mea, te novum possit eam. In pri reque accumsan, quidam noster interpretaris in est.[^4] Sale populo petentium vel eu, eam in alii novum voluptatum, te lorem postulant has.[^5]
        ${''}
        No hendrerit efficiendi eam. Vim ne ferri populo voluptatum, et usu laboramus scribentur, per illud inermis consetetur id.[^a]
        ${''}
        Eu graeco blandit instructior pro, ut vidisse mediocrem qui. Ex ferri melius evertitur qui. At nec eripuit legimus.[^b] Ut meis solum recusabo eos, usu in[^c] assueverit eloquentiam, has facilis scribentur ea. No hendrerit efficiendi eam. Vim ne ferri populo voluptatum, et usu laboramus scribentur, per illud inermis consetetur id.[^d]
        ${''}
        # Part 3
        In has assum falli habemus, timeam apeirian forensibus nam no, mutat facer antiopam in pri. Mel et vocent scribentur.[^11]
        ${''}
        > In has assum falli habemus, timeam apeirian forensibus nam no, mutat facer antiopam in pri. Te sea stet deserunt, vel tritani eligendi platonem ut, sea ea fugit iriure. Usu at elaboraret scriptorem signiferumque, cetero reprimique est cu. Ei eos deleniti electram. Prima prompta partiendo ius ne. Modo omnes neglegentur cu vel, nisl illum vel ex. Mel et vocent scribentur.[^21]
        ${''}
        Prima prompta partiendo ius ne. Modo omnes neglegentur cu vel, nisl illum vel ex. Mel et vocent scribentur.[^31]
        ${''}
        Prima prompta partiendo ius ne. Modo omnes neglegentur cu vel, nisl illum vel ex. Mel et vocent scribentur.[^41]
        ${''}
        [^1]: See @JIPPChristKingPaul2015, 50.
        [^2]: Jipp in -@JIPPChristKingPaul2015, 45, says, “Sale populo petentium vel eu, eam in alii novum voluptatum, te lorem postulant has”.
        [^3]: This is from Journal article --@gaventaLouisMartynGalatians2000, 99.
        [^4]: Lorem ipsum dolor sit amet, cibo eripuit consulatu at vim. No quando animal eam, ea timeam ancillae incorrupte usu. Graece insolens eloquentiam te mea, te novum possit eam. In pri reque accumsan, quidam noster interpretaris in es. See @WANRomansIntroductionStudy2021, 45.
        [^5]: See @johnsonTransformationMindMoral2003, 215.
        [^a]: Footnote 1.
        [^b]: Footnote 2.
        [^c]: Wright in -@wrightPaulFreshPerspective2005 says, “Modo omnes neglegentur cu vel.”
        [^d]: Abraham in -@abrahamPostcolonialTheologies2015, says, “Ei eos deleniti electram. Prima prompta partiendo ius ne.”
        [^11]: See @JIPPMessianicTheologyNew2020
        [^21]: See @jippDivineVisitationsHospitality2013. Dunn in @dunnRomans181988, says, “Mel et vocent scribentur.”
        [^31]: Abraham in -@abrahamPostcolonialTheologies2015, says, “Ei eos deleniti electram. Prima prompta partiendo ius ne.”
        [^41]: Wright in -@wrightPaulFreshPerspective2005 says, “Modo omnes neglegentur cu vel.”
      `,
    },
    {
      testName: 'Footnote already at the bottom does not add an extra newline',
      before: dedent`
        Line [^alpha]
        ${''}
        [^alpha]: bravo and charlie.
      `,
      after: dedent`
        Line [^alpha]
        ${''}
        [^alpha]: bravo and charlie.
      `,
    },
    {
      testName: 'Make sure that a footnote placed between footnotes that already have content at the end of the file properly gets properly ordered',
      before: dedent`
        reference A [^1]
        ${''}
        reference C [^2]
        [^2]: footnote C (inserted between A and B)
        ${''}
        reference B [^2]
        ${''}
        [^1]: footnote A (first in document)
        [^2]: footnote B (last in document)
      `,
      after: dedent`
        reference A [^1]
        ${''}
        reference C [^2]
        reference B [^2]
        ${''}
        [^1]: footnote A (first in document)
        [^2]: footnote C (inserted between A and B)
        [^2]: footnote B (last in document)
      `,
    },
    {
      // accounts for https://github.com/platers/obsidian-linter/issues/389
      testName: 'Make sure that links that are the footnote text get moved to the bottom correctly',
      before: dedent`
        xxx[^1]

        [^1]:[b](http://b.com)

        - [a](http://a.com)
      `,
      after: dedent`
        xxx[^1]

        - [a](http://a.com)

        [^1]:[b](http://b.com)
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/626
      testName: 'Make sure that footnote references are not accidentally reordered when there are multiple references to the same footnote where the first and last reference to the footnote have other footnote references in between them',
      before: dedent`
        First,[^1] followed by the Second,[^2] and then the First[^1] again.
        ${''}
        [^1]: First Reference
        [^2]: Second reference
      `,
      after: dedent`
        First,[^1] followed by the Second,[^2] and then the First[^1] again.
        ${''}
        [^1]: First Reference
        [^2]: Second reference
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/784
      testName: 'A footnote reference wrapped by 2 references with one at the start of a file should not cause an infinite loop and should move each reference to the end of the file',
      before: dedent`
        [^2]: a
        ${''}
        a[^2]
        ${''}
        [^2]: b
      `,
      after: dedent`
        a[^2]
        ${''}
        [^2]: a
        [^2]: b
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/359
      testName: 'Moving footnotes to the end of the file sorts footnote definitions by first reference in document',
      before: dedent`
        aaaaaa[^1]
        cccccc[^3]
        ddddd[^4]
        bbbbb[^2]
        fffffff[^5]
        ${''}
        [^1]: a-footnote
        [^2]: b-footnote
        [^3]: c-footnote
        [^4]: d-footnote
        [^5]: f-footnote
      `,
      after: dedent`
        aaaaaa[^1]
        cccccc[^3]
        ddddd[^4]
        bbbbb[^2]
        fffffff[^5]
        ${''}
        [^1]: a-footnote
        [^3]: c-footnote
        [^4]: d-footnote
        [^2]: b-footnote
        [^5]: f-footnote
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/902
      testName: 'Moving footnotes to the end of the file should make sure that there are no empty lines between footnotes',
      before: dedent`
        AAA[^1]
        ${''}
        BBB[^2]
        ${''}
        Something[^foo-bar]
        ${''}
        CCC[^hello-world]
        ${''}
        DDD[^3]
        ${''}
        [^foo-bar]: Some text.
        [^1]: A
        [^2]: B
        [^hello-world]: C
        [^3]: D
        ${''}
        More text.
      `,
      after: dedent`
        AAA[^1]
        ${''}
        BBB[^2]
        ${''}
        Something[^foo-bar]
        ${''}
        CCC[^hello-world]
        ${''}
        DDD[^3]
        ${''}
        More text.
        ${''}
        [^1]: A
        [^2]: B
        [^foo-bar]: Some text.
        [^hello-world]: C
        [^3]: D
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1006
      testName: 'Moving footnotes to the bottom of the file should properly order values even when links are present',
      before: dedent`
        Paragraph 1. [^4]
        ${''}
        Paragraph 2. [^1]
        ${''}
        Paragraph 3. [^2]
        ${''}
        Paragraph 4. [^3]
        ${''}
        [^1]: [1111](111)
        [^2]: [2222](222)
        [^3]: [3333](333)
        [^4]: [4444](4444)
      `,
      after: dedent`
        Paragraph 1. [^4]
        ${''}
        Paragraph 2. [^1]
        ${''}
        Paragraph 3. [^2]
        ${''}
        Paragraph 4. [^3]
        ${''}
        [^4]: [4444](4444)
        [^1]: [1111](111)
        [^2]: [2222](222)
        [^3]: [3333](333)
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1392
      testName: 'Moving footnotes to the bottom of the file when including blank lines between footnotes should not change a file with footnotes at the end with blank lines between them already',
      before: dedent`
        This is the first footnote.[^1] This is the second.[^2]
        ${''}
        [^1]: Hey, I am a footnote!
        ${''}
        [^2]: Me too!
      `,
      after: dedent`
        This is the first footnote.[^1] This is the second.[^2]
        ${''}
        [^1]: Hey, I am a footnote!
        ${''}
        [^2]: Me too!
      `,
      options: {
        includeBlankLineBetweenFootnotes: true,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1481
      testName: 'Moving footnotes to the bottom of the file when the file is empty should not add a blank line',
      before: dedent``,
      after: dedent``,
    },
    { // relates to https://github.com/platers/obsidian-linter/issues/1481
      testName: 'Moving footnotes to the bottom of the file when the file has no footnotes should not add a blank line',
      before: dedent`
        Here is some content
      `,
      after: dedent`
        Here is some content
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1439
      testName: 'Moving footnotes to the bottom preserves inline code values in the body when footnotes are interspersed',
      before: dedent`
        Here is \`first code\` in the body.[^1]
        ${''}
        [^1]: Footnote one.
        ${''}
        Here is \`second code\` in the body.[^2]
        ${''}
        [^2]: Footnote two.
      `,
      after: dedent`
        Here is \`first code\` in the body.[^1]
        ${''}
        Here is \`second code\` in the body.[^2]
        ${''}
        [^1]: Footnote one.
        [^2]: Footnote two.
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1439
      testName: 'Moving footnotes to the bottom preserves inline code values inside footnotes',
      before: dedent`
        Body text.[^1]
        ${''}
        [^1]: Footnote with \`code inside\`.
        ${''}
        More body text.
      `,
      after: dedent`
        Body text.[^1]
        ${''}
        More body text.
        ${''}
        [^1]: Footnote with \`code inside\`.
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1439
      testName: 'Moving footnotes to the bottom does not mix inline code between body and footnotes with multiple occurrences',
      before: dedent`
        Body has \`alpha\` and \`beta\`.[^1]
        ${''}
        [^1]: Footnote has \`gamma\`.
        ${''}
        More body has \`delta\`.[^2]
        ${''}
        [^2]: Another footnote has \`epsilon\`.
      `,
      after: dedent`
        Body has \`alpha\` and \`beta\`.[^1]
        ${''}
        More body has \`delta\`.[^2]
        ${''}
        [^1]: Footnote has \`gamma\`.
        [^2]: Another footnote has \`epsilon\`.
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1439
      testName: 'Moving footnotes to the bottom does not mix inline code between body and footnotes when includeBlankLineBetweenFootnotes is true',
      before: dedent`
        Body has \`body-code\`.[^1]
        ${''}
        [^1]: Footnote has \`footnote-code-1\`.
        ${''}
        More body.[^2]
        ${''}
        [^2]: Another footnote has \`footnote-code-2\`.
      `,
      after: dedent`
        Body has \`body-code\`.[^1]
        ${''}
        More body.[^2]
        ${''}
        [^1]: Footnote has \`footnote-code-1\`.
        ${''}
        [^2]: Another footnote has \`footnote-code-2\`.
      `,
      options: {
        includeBlankLineBetweenFootnotes: true,
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1398
      testName: 'Moving footnotes to the bottom matches footnote references to footnote keys regardless of case',
      before: dedent`
        hello [^testkey]
        ${''}
        [^testKey]: testing
        ${''}
        After
      `,
      after: dedent`
        hello [^testkey]
        ${''}
        After
        ${''}
        [^testKey]: testing
      `,
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1398
      testName: 'Moving footnotes to the bottom sorts footnotes by their first reference regardless of the case of the reference',
      before: dedent`
        First [^B] and then [^a] and [^b]
        ${''}
        [^a]: first
        [^b]: second
      `,
      after: dedent`
        First [^B] and then [^a] and [^b]
        ${''}
        [^b]: second
        [^a]: first
      `,
    },
  ],
});

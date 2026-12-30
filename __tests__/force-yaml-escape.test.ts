import dedent from 'ts-dedent';
import {ruleTest} from './common';
import ForceYamlEscape from '../src/rules/force-yaml-escape';

ruleTest({
  RuleBuilderClass: ForceYamlEscape,
  testCases: [
    {
      testName: 'Escapes the value of a key that holds a colon without touching the key',
      before: dedent`
        ---
        dc:creator: Jane Doe
        ---
      `,
      after: dedent`
        ---
        dc:creator: "Jane Doe"
        ---
      `,
      options: {
        forceYamlEscape: ['dc:creator'],
      },
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1719
      testName: 'An inline comment is not escaped as a part of the value',
      before: dedent`
        ---
        key: value # x
        ---
      `,
      after: dedent`
        ---
        key: "value" # x
        ---
      `,
      options: {
        forceYamlEscape: ['key'],
      },
    },
  ],
});

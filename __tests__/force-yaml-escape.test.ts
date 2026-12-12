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
  ],
});

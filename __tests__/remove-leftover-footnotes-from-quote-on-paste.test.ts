import RemoveLeftoverFootnotesFromQuoteOnPaste from '../src/rules/remove-leftover-footnotes-from-quote-on-paste';
import {ruleTest} from './common';

ruleTest({
  RuleBuilderClass: RemoveLeftoverFootnotesFromQuoteOnPaste,
  testCases: [
    {
      testName: 'Preserves existing removal inside fenced code, which this paste rule does not ignore',
      before: '```\nText.50\n```',
      after: '```\nText\n```',
    },
    {
      testName: 'Leaves leftover footnotes inside a disabled section unchanged',
      before: '<!-- linter-disable -->\nText.50\n<!-- linter-enable -->\n\nText.60',
      after: '<!-- linter-disable -->\nText.50\n<!-- linter-enable -->\n\nText',
    },
    {
      testName: 'Removes a leftover footnote after a protected link without changing its contents',
      before: '[Text.50](target).60 [[Text.70]],80',
      after: '[Text.50](target) [[Text.70]]',
    },
    { // accounts for https://github.com/platers/obsidian-linter/issues/1526
      testName: 'Leaves numbers that continue past the digits, like IP addresses and wildcards, unchanged',
      before: 'export no_proxy="localhost,127.0.0.1,::1,*.local,10.*,172.*,192.168.*"',
      after: 'export no_proxy="localhost,127.0.0.1,::1,*.local,10.*,172.*,192.168.*"',
    },
    {
      testName: 'Removes leftover footnotes followed by whitespace, punctuation or the end of the text',
      before: 'First quote.12 Second quote,3, and the end.45',
      after: 'First quote Second quote, and the end',
    },
  ],
});

import {Options, RuleType} from '../rules';
import RuleBuilder, {ExampleBuilder, OptionBuilderBase} from './rule-builder';
import dedent from 'ts-dedent';
import {removeSpacesInLinkText} from '../utils/mdast';
import {removeSpacesInWikiLinkText} from '../utils/regex';
import {IgnoreTypes} from '../utils/ignore-types';
import {LintContext, ProtectedRanges} from '../utils/protected-ranges';

class RemoveLinkSpacingOptions implements Options {}

@RuleBuilder.register
export default class RemoveLinkSpacing extends RuleBuilder<RemoveLinkSpacingOptions> {
  constructor() {
    super({
      nameKey: 'rules.remove-link-spacing.name',
      descriptionKey: 'rules.remove-link-spacing.description',
      type: RuleType.SPACING,
    });
  }
  get OptionsClass(): new () => RemoveLinkSpacingOptions {
    return RemoveLinkSpacingOptions;
  }
  apply(text: string, options: RemoveLinkSpacingOptions, protectedRanges: ProtectedRanges): string {
    text = removeSpacesInLinkText(text, protectedRanges);
    // Wiki links are found with a regex rather than in the parsed document, so code and math have to be ruled out here.
    // The ranges are looked up again because the text may have just changed.
    const wikiLinkProtectedRanges = LintContext.for(text).protectedRangesFor([...this.ignoreTypes, IgnoreTypes.code, IgnoreTypes.inlineCode, IgnoreTypes.math]);
    return removeSpacesInWikiLinkText(text, wikiLinkProtectedRanges);
  }
  get exampleBuilders(): ExampleBuilder<RemoveLinkSpacingOptions>[] {
    return [
      new ExampleBuilder({
        description: 'Space in regular markdown link text',
        before: dedent`
          [ here is link text1 ](link_here)
          [ here is link text2](link_here)
          [here is link text3 ](link_here)
          [here is link text4](link_here)
          [\there is link text5\t](link_here)
          [](link_here)
          **Note that image markdown syntax does not get affected even if it is transclusion:**
          ![\there is link text6 ](link_here)
        `,
        after: dedent`
          [here is link text1](link_here)
          [here is link text2](link_here)
          [here is link text3](link_here)
          [here is link text4](link_here)
          [here is link text5](link_here)
          [](link_here)
          **Note that image markdown syntax does not get affected even if it is transclusion:**
          ![\there is link text6 ](link_here)
        `,
      }),
      new ExampleBuilder({
        description: 'Space in wiki link text',
        before: dedent`
          [[link_here| here is link text1 ]]
          [[link_here|here is link text2 ]]
          [[link_here| here is link text3]]
          [[link_here|here is link text4]]
          [[link_here|\there is link text5\t]]
          ![[link_here|\there is link text6\t]]
          [[link_here]]
        `,
        after: dedent`
          [[link_here|here is link text1]]
          [[link_here|here is link text2]]
          [[link_here|here is link text3]]
          [[link_here|here is link text4]]
          [[link_here|here is link text5]]
          ![[link_here|here is link text6]]
          [[link_here]]
        `,
      }),
    ];
  }
  get optionBuilders(): OptionBuilderBase<RemoveLinkSpacingOptions>[] {
    return [];
  }
}

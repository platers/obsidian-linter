import {getLanguageSourceFile, localeMap, localeToFileName} from '../src/lang/helpers';
import {DEFAULT_LINTER_ALIASES_HELPER_KEY, DISABLED_RULES_KEY} from '../src/utils/yaml';
import * as fs from 'fs';

describe('Locales all map back to a unique file that exists', () => {
  const locales = Object.keys(localeMap);
  const localesFromFileReference = Object.keys(localeToFileName);

  it('Number of locales and locale references to files should be equal', () =>{
    expect(locales.length).toBe(localesFromFileReference.length);
  });

  const localePaths = new Set<string>();
  let path: string;
  for (const locale of locales) {
    path = getLanguageSourceFile(locale);
    localePaths.add(path);

    it(`"${locale}" refers to an existing file "${path}"`, () => {
      expect(fs.existsSync(path)).toBe(true);
    });
  }

  it('Number of unique locale paths should be the same as the number of locales', () =>{
    expect(locales.length).toBe(localePaths.size);
  });
});

describe('Locale strings render without stray combining marks', () => {
  // a vowel sign that does not follow a letter is shown with a dotted circle
  const strayCombiningMark = /(?:^|[^\p{L}\p{M}])[\u0900-\u0903\u093A-\u093C\u093E-\u094F]/u;

  for (const locale of Object.keys(localeMap)) {
    it(`"${locale}" has no combining mark without a base letter`, () => {
      const strings = JSON.stringify(localeMap[locale]).split('"');
      expect(strings.filter((text) => strayCombiningMark.test(text))).toEqual([]);
    });
  }
});

describe('Hindi frontmatter key names', () => {
  it('names the literal keys that get moved instead of translating them', () => {
    const message = localeMap['hi'].commands['migrate-old-frontmatter-keys']['start-message'];
    expect(message).toContain(DEFAULT_LINTER_ALIASES_HELPER_KEY);
    expect(message).toContain(DISABLED_RULES_KEY);
  });
});

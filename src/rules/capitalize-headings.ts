import { Options, RuleType } from '../rules';
import RuleBuilder, { BooleanOptionBuilder, DropdownOptionBuilder, ExampleBuilder, OptionBuilderBase, ListItemOptionBuilder, TextOptionBuilder } from './rule-builder';
import dedent from 'ts-dedent';
import { IgnoreTypes } from '../utils/ignore-types';
import { DocumentProjection, ProjectionReplacement } from '../utils/document-projection';
import { getPositions, MDAstTypes } from '../utils/mdast';
import { allHeadersRegex, escapeRegExp, unicodeLetterRegex, whitespaceSplitterRegex, wikiLinkRegex } from '../utils/regex';
import { ProtectedRanges } from '../utils/protected-ranges';
import { textReplacement } from '../utils/strings';
import { applyNonOverlappingReplacements } from '../utils/text-edits';
import { noWhitespace } from '../utils/validation';

type Style = 'Title Case' | 'ALL CAPS' | 'First letter';

type HeadingLink = { start: number, end: number, labelStart?: number, labelEnd?: number, hasWord?: boolean };

function findMarkdownLabelEnd(text: string, start: number, end: number): number {
  let depth = 1;
  for (let i = start + 1; i < end; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '[') {
      depth++;
    } else if (text[i] === ']' && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function getProjectedMarkdownLinks(text: string, projection: DocumentProjection): HeadingLink[] {
  const links: HeadingLink[] = [];
  for (const position of getPositions(MDAstTypes.Link, text)) {
    const start = projection.sourceToProjection(position.start.offset);
    const end = projection.sourceToProjection(position.end.offset);
    if (start === undefined || end === undefined || projection.isToken(start) ||
        projection.text[start] !== '[' || projection.text[end - 1] !== ')') {
      continue;
    }
    const labelEnd = findMarkdownLabelEnd(projection.text, start, end);
    if (labelEnd !== -1 && projection.text[labelEnd + 1] === '(') {
      links.push({ start, end, labelStart: start + 1, labelEnd });
    }
  }
  return links;
}

// Replace link syntax (and non-editable links/embeds) with protected whitespace/word tokens so the
// existing heading capitalization logic runs directly on link display text without touching targets.
function projectHeadingLinks(
  headerText: string,
  headingOffset: number,
  markdownLinks: HeadingLink[],
  maskSuffix: boolean,
): DocumentProjection | null {
  const links: HeadingLink[] = markdownLinks
    .filter((link) => link.start >= headingOffset && link.end <= headingOffset + headerText.length)
    .map((link) => ({
      start: link.start - headingOffset,
      end: link.end - headingOffset,
      labelStart: link.labelStart - headingOffset,
      labelEnd: link.labelEnd - headingOffset,
    }));

  for (const wikiMatch of headerText.matchAll(wikiLinkRegex)) {
    const start = wikiMatch.index;
    const end = start + wikiMatch[0].length;
    let backslashes = 0;
    while (start > backslashes && headerText[start - 1 - backslashes] === '\\') {
      backslashes++;
    }
    if (backslashes % 2 === 1 || links.some((link) => start < link.end && end > link.start)) {
      continue;
    }
    if (wikiMatch[1] === '!') {
      links.push({ start, end });
    } else if (wikiMatch[3]) {
      links.push({ start, end, labelStart: start + 2 + wikiMatch[2].length + 1, labelEnd: end - 2 });
    } else {
      links.push({ start, end, hasWord: unicodeLetterRegex.test(wikiMatch[2]) });
    }
  }
  if (links.length === 0) {
    return null;
  }

  links.sort((a, b) => a.start - b.start);
  const replacements: ProjectionReplacement[] = [];
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const nextStart = i + 1 < links.length ? links[i + 1].start : headerText.length;
    const hasLabel = link.labelStart !== undefined && link.labelEnd !== undefined && link.labelEnd > link.labelStart;
    let closeEnd = link.end;
    if (maskSuffix && (hasLabel || link.hasWord !== undefined)) {
      while (closeEnd < nextStart && !/[\s[\]()]/.test(headerText[closeEnd])) {
        closeEnd++;
      }
    }
    if (hasLabel) {
      replacements.push({ startIndex: link.start, endIndex: link.labelStart, token: ' ' });
      replacements.push({ startIndex: link.labelEnd, endIndex: closeEnd, token: ' ' });
    } else {
      replacements.push({ startIndex: link.start, endIndex: closeEnd, token: link.hasWord ? ' a ' : ' ' });
    }
  }
  return new DocumentProjection(headerText, replacements);
}

class CapitalizeHeadingsOptions implements Options {
  style?: Style = 'Title Case';
  ignoreWords?: string[] = [
    'macOS',
    'iOS',
    'iPhone',
    'iPad',
    'JavaScript',
    'TypeScript',
    'AppleScript',
    'I',
  ];
  lowercaseWords?: string[] = [
    'a',
    'an',
    'the',
    'aboard',
    'about',
    'abt.',
    'above',
    'abreast',
    'absent',
    'across',
    'after',
    'against',
    'along',
    'aloft',
    'alongside',
    'amid',
    'amidst',
    'mid',
    'midst',
    'among',
    'amongst',
    'anti',
    'apropos',
    'around',
    'round',
    'as',
    'aslant',
    'astride',
    'at',
    'atop',
    'ontop',
    'bar',
    'barring',
    'before',
    'B4',
    'behind',
    'below',
    'beneath',
    'neath',
    'beside',
    'besides',
    'between',
    '\'tween',
    'beyond',
    'but',
    'by',
    'chez',
    'circa',
    'c.',
    'ca.',
    'come',
    'concerning',
    'contra',
    'counting',
    'cum',
    'despite',
    'spite',
    'down',
    'during',
    'effective',
    'ere',
    'except',
    'excepting',
    'excluding',
    'failing',
    'following',
    'for',
    'from',
    'in',
    'including',
    'inside',
    'into',
    'less',
    'like',
    'minus',
    'modulo',
    'mod',
    'near',
    'nearer',
    'nearest',
    'next',
    'notwithstanding',
    'of',
    'o\'',
    'off',
    'offshore',
    'on',
    'onto',
    'opposite',
    'out',
    'outside',
    'over',
    'o\'er',
    'pace',
    'past',
    'pending',
    'per',
    'plus',
    'post',
    'pre',
    'pro',
    'qua',
    're',
    'regarding',
    'respecting',
    'sans',
    'save',
    'saving',
    'short',
    'since',
    'sub',
    'than',
    'through',
    'thru',
    'throughout',
    'thruout',
    'till',
    'times',
    'to',
    't\'',
    'touching',
    'toward',
    'towards',
    'under',
    'underneath',
    'unlike',
    'until',
    'unto',
    'up',
    'upon',
    'versus',
    'vs.',
    'v.',
    'via',
    'vice',
    'vis-à-vis',
    'wanting',
    'with',
    'w/',
    'w.',
    'c̄',
    'within',
    'w/i',
    'without',
    '\'thout',
    'w/o',
    'abroad',
    'adrift',
    'aft',
    'afterward',
    'afterwards',
    'ahead',
    'apart',
    'ashore',
    'aside',
    'away',
    'back',
    'backward',
    'backwards',
    'beforehand',
    'downhill',
    'downstage',
    'downstairs',
    'downstream',
    'downward',
    'downwards',
    'downwind',
    'east',
    'eastward',
    'eastwards',
    'forth',
    'forward',
    'forwards',
    'heavenward',
    'heavenwards',
    'hence',
    'henceforth',
    'here',
    'hereby',
    'herein',
    'hereof',
    'hereto',
    'herewith',
    'home',
    'homeward',
    'homewards',
    'indoors',
    'inward',
    'inwards',
    'leftward',
    'leftwards',
    'north',
    'northeast',
    'northward',
    'northwards',
    'northwest',
    'now',
    'onward',
    'onwards',
    'outdoors',
    'outward',
    'outwards',
    'overboard',
    'overhead',
    'overland',
    'overseas',
    'rightward',
    'rightwards',
    'seaward',
    'seawards',
    'skywards',
    'skyward',
    'south',
    'southeast',
    'southwards',
    'southward',
    'southwest',
    'then',
    'thence',
    'thenceforth',
    'there',
    'thereby',
    'therein',
    'thereof',
    'thereto',
    'therewith',
    'together',
    'underfoot',
    'underground',
    'uphill',
    'upstage',
    'upstairs',
    'upstream',
    'upward',
    'upwards',
    'upwind',
    'west',
    'westward',
    'westwards',
    'when',
    'whence',
    'where',
    'whereby',
    'wherein',
    'whereto',
    'wherewith',
    'although',
    'because',
    'considering',
    'given',
    'granted',
    'if',
    'lest',
    'once',
    'provided',
    'providing',
    'seeing',
    'so',
    'supposing',
    'though',
    'unless',
    'whenever',
    'whereas',
    'wherever',
    'while',
    'whilst',
    'ago',
    'inasmuch',
    'even',
    'whether',
    'whose',
    'whoever',
    'why',
    'how',
    'whatever',
    'what',
    'both',
    'and',
    'or',
    'either',
    'neither',
    'nor',
    'just',
    'rather',
    'such',
    'that',
    'yet',
    'is',
    'it',
  ];
  startingWordIgnoreCharacters?: string = '\'"(‘“-';
  endingWordIgnoreCharacters?: string = '.?!,:;\'")”’0123456789-';
  ignoreCasedWords?: boolean = true;
}

@RuleBuilder.register
export default class CapitalizeHeadings extends RuleBuilder<CapitalizeHeadingsOptions> {
  constructor() {
    super({
      nameKey: 'rules.capitalize-headings.name',
      descriptionKey: 'rules.capitalize-headings.description',
      type: RuleType.HEADING,
      hasSpecialExecutionOrder: true, // this is meant to run at the end after all headers have been updated, added, or removed from the file
      ruleIgnoreTypes: [IgnoreTypes.code, IgnoreTypes.inlineCode, IgnoreTypes.yaml, IgnoreTypes.image, IgnoreTypes.tag],
    });
  }
  get OptionsClass(): new () => CapitalizeHeadingsOptions {
    return CapitalizeHeadingsOptions;
  }
  apply(text: string, options: CapitalizeHeadingsOptions, protectedRanges: ProtectedRanges): string {
    const projection = protectedRanges.projection();
    const replacements: textReplacement[] = [];
    let markdownLinks: HeadingLink[] | undefined;
    for (const match of projection.text.matchAll(allHeadersRegex)) {
      // skip empty headers as there is nothing to capitalize (see https://github.com/platers/obsidian-linter/issues/1531)
      if (!match[4] || match[4].trim() == '') {
        continue;
      }

      const headingMarkdownLinks = match[4].includes('](') ? (markdownLinks ??= getProjectedMarkdownLinks(text, projection)) : [];
      const view = match[4].includes('[[') || headingMarkdownLinks.length > 0
        ? projectHeadingLinks(match[0], match.index, headingMarkdownLinks, options.style !== 'ALL CAPS')
        : null;
      const headerText = view ? view.text : match[0];

      const addReplacement = (startIndex: number, endIndex: number, value: string) => {
        const mapped = view ? view.editRangeToSource({ startIndex, endIndex }) : { startIndex, endIndex };
        if (!mapped) {
          return;
        }
        const range = projection.editRangeToSource({ startIndex: match.index + mapped.startIndex, endIndex: match.index + mapped.endIndex });
        if (range && text.substring(range.startIndex, range.endIndex) !== value) {
          replacements.push({ ...range, value });
        }
      };
      if (options.style === 'ALL CAPS') {
        // Case conversion can expand a character (ß -> SS). Never uppercase protected text,
        // including tokens that the old case-insensitive restore would have restored unchanged.
        let offset = 0;
        for (const character of headerText) {
          addReplacement(offset, offset + character.length, character.toUpperCase());
          offset += character.length;
        }
        continue;
      }

      const words = [...headerText.matchAll(whitespaceSplitterRegex)];
      const capitalizedWords = this.capitalizeHeading(headerText, options).split(' ');
      let cursor = 0;
      for (let index = 0; index < words.length; index++) {
        const word = words[index];
        addReplacement(cursor, word.index, index === 0 ? '' : ' ');
        addReplacement(word.index, word.index + word[0].length, capitalizedWords[index]);
        cursor = word.index + word[0].length;
      }
      addReplacement(cursor, headerText.length, '');
    }
    return applyNonOverlappingReplacements(text, replacements);
  }
  capitalizeHeading(text: string, options: CapitalizeHeadingsOptions): string {
    return text.replace(allHeadersRegex, (headerText: string) => {
      if (options.style === 'ALL CAPS') {
        return headerText.toUpperCase(); // convert full heading to uppercase
      }

      const capitalizeJustFirstLetter = options.style === 'First letter';
      // split by whitespace
      const headerWords = headerText.match(whitespaceSplitterRegex);
      if (!headerWords) {
        return headerText;
      }

      const startingCustomRegexGroup = options.startingWordIgnoreCharacters?.length == 0 ? '' : `[${escapeRegExp(options.startingWordIgnoreCharacters)}]?`;
      const endingCustomRegexGroup = options.endingWordIgnoreCharacters?.length == 0 ? '' : `[${escapeRegExp(options.endingWordIgnoreCharacters)}]*`;
      const wordRegex = new RegExp(`^${startingCustomRegexGroup}[\\p{L}’'-]{1,}${endingCustomRegexGroup}$`, 'u');
      const keepCasing = options.ignoreWords;
      const ignoreShortWords = options.lowercaseWords;
      let firstWord = true;
      for (let j = 1; j < headerWords.length; j++) {
        // based on https://stackoverflow.com/a/62032796 "/\p{L}/u" accounts for all unicode letters across languages
        const isWord = headerWords[j].match(wordRegex);
        if (!isWord || headerWords[j] === '-' || headerWords[j] === '\'') {
          continue;
        }

        let indexToCapitalize = 0;
        if (options.startingWordIgnoreCharacters?.includes(headerWords[j][0])) {
          indexToCapitalize = 1;
        }

        const ignoreCasedWord = options.ignoreCasedWords && headerWords[j] !== headerWords[j].toLowerCase();
        const keepWordCasing = ignoreCasedWord || keepCasing.includes(headerWords[j]);
        if (!keepWordCasing) {
          headerWords[j] = headerWords[j].toLowerCase();
          const ignoreWord = ignoreShortWords.includes(headerWords[j]);
          if ((!ignoreWord && !capitalizeJustFirstLetter) || firstWord === true) {
            if (indexToCapitalize === 0) {
              headerWords[j] = headerWords[j][indexToCapitalize].toUpperCase() + headerWords[j].slice(indexToCapitalize + 1);
            } else {
              headerWords[j] = headerWords[j][0] + headerWords[j][indexToCapitalize].toUpperCase() + headerWords[j].slice(indexToCapitalize + 1);
            }
          }
        }

        firstWord = false;

        // if the user wants to keep casing and capitalize just the first letter then there is no need to lowercase any other word after the first word
        if (options.ignoreCasedWords && capitalizeJustFirstLetter) {
          break;
        }
      }

      return headerWords.join(' ');
    });
  }
  get exampleBuilders(): ExampleBuilder<CapitalizeHeadingsOptions>[] {
    return [
      new ExampleBuilder({
        description: 'With `Title case=true`, `Ignore cased words=false`',
        before: dedent`
          # this is a heading 1
          ## THIS IS A HEADING 2
          ### a heading 3
        `,
        after: dedent`
          # This is a Heading 1
          ## This is a Heading 2
          ### A Heading 3
        `,
        options: {
          style: 'Title Case',
          ignoreCasedWords: false,
        },
      }),
      new ExampleBuilder({
        description: 'With `Title Case=true`, `Ignore cased words=true`',
        before: dedent`
          # this is a heading 1
          ## THIS IS A HEADING 2
          ### a hEaDiNg 3
        `,
        after: dedent`
          # This is a Heading 1
          ## THIS IS A HEADING 2
          ### A hEaDiNg 3
        `,
        options: {
          style: 'Title Case',
          ignoreCasedWords: true,
        },
      }),
      new ExampleBuilder({
        description: 'With `First letter=true`',
        before: dedent`
          # this is a heading 1
          ## this is a heading 2
        `,
        after: dedent`
          # This is a heading 1
          ## This is a heading 2
        `,
        options: {
          style: 'First letter',
        },
      }),
      new ExampleBuilder({
        description: 'With `ALL CAPS=true`',
        before: dedent`
          # this is a heading 1
          ## this is a heading 2
        `,
        after: dedent`
          # THIS IS A HEADING 1
          ## THIS IS A HEADING 2
        `,
        options: {
          style: 'ALL CAPS',
        },
      }),
    ];
  }
  get optionBuilders(): OptionBuilderBase<CapitalizeHeadingsOptions>[] {
    return [
      new DropdownOptionBuilder({
        OptionsClass: CapitalizeHeadingsOptions,
        nameKey: 'rules.capitalize-headings.style.name',
        descriptionKey: 'rules.capitalize-headings.style.description',
        optionsKey: 'style',
        records: [
          {
            value: 'Title Case',
            description: 'Capitalize Using Title Case Rules',
          },
          {
            value: 'ALL CAPS',
            description: 'CAPITALIZE THE WHOLE TITLE',
          },
          {
            value: 'First letter',
            description: 'Only capitalize the first letter',
          },
        ],
      }),
      new BooleanOptionBuilder({
        OptionsClass: CapitalizeHeadingsOptions,
        nameKey: 'rules.capitalize-headings.ignore-case-words.name',
        descriptionKey: 'rules.capitalize-headings.ignore-case-words.description',
        optionsKey: 'ignoreCasedWords',
      }),
      new ListItemOptionBuilder({
        OptionsClass: CapitalizeHeadingsOptions,
        nameKey: 'rules.capitalize-headings.ignore-words.name',
        descriptionKey: 'rules.capitalize-headings.ignore-words.description',
        emptyStateKey: 'rules.capitalize-headings.ignore-words.empty-state',
        fieldNamePlaceholderKey: 'rules.capitalize-headings.ignore-words.placeholder-text',
        optionsKey: 'ignoreWords',
        validator: noWhitespace,
      }),
      new ListItemOptionBuilder({
        OptionsClass: CapitalizeHeadingsOptions,
        nameKey: 'rules.capitalize-headings.lowercase-words.name',
        descriptionKey: 'rules.capitalize-headings.lowercase-words.description',
        emptyStateKey: 'rules.capitalize-headings.lowercase-words.empty-state',
        fieldNamePlaceholderKey: 'rules.capitalize-headings.lowercase-words.placeholder-text',
        optionsKey: 'lowercaseWords',
        validator: noWhitespace,
      }),
      new TextOptionBuilder({
        OptionsClass: CapitalizeHeadingsOptions,
        nameKey: 'rules.capitalize-headings.starting-word-ignore-characters.name',
        descriptionKey: 'rules.capitalize-headings.starting-word-ignore-characters.description',
        optionsKey: 'startingWordIgnoreCharacters',
      }),
      new TextOptionBuilder({
        OptionsClass: CapitalizeHeadingsOptions,
        nameKey: 'rules.capitalize-headings.ending-word-ignore-characters.name',
        descriptionKey: 'rules.capitalize-headings.ending-word-ignore-characters.description',
        optionsKey: 'endingWordIgnoreCharacters',
      }),
    ];
  }
}

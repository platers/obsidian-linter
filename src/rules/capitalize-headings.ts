import { Options, RuleType } from '../rules';
import RuleBuilder, { BooleanOptionBuilder, DropdownOptionBuilder, ExampleBuilder, OptionBuilderBase, ListItemOptionBuilder, TextOptionBuilder } from './rule-builder';
import dedent from 'ts-dedent';
import { IgnoreTypes } from '../utils/ignore-types';
import { allHeadersRegex, escapeRegExp, whitespaceSplitterRegex } from '../utils/regex';
import { ProtectedRanges } from '../utils/protected-ranges';
import { textReplacement } from '../utils/strings';
import { applyNonOverlappingReplacements } from '../utils/text-edits';
import { noWhitespace } from '../utils/validation';

type Style = 'Title Case' | 'ALL CAPS' | 'First letter';

type HeadingSegment =
  | { kind: 'text', start: number, end: number, inLink: boolean, afterLink: boolean }
  | { kind: 'wikiTarget', start: number, end: number };

function findWikiLink(text: string, start: number, end: number): { pipeIndex: number, linkEnd: number } | null {
  let pipeIndex = -1;
  let i = start + 2;
  while (i + 1 < end) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '[' && text[i + 1] === '[') {
      return null;
    }
    if (text[i] === ']' && text[i + 1] === ']') {
      return i === start + 2 ? null : { pipeIndex, linkEnd: i + 2 };
    }
    if (text[i] === '|' && pipeIndex === -1) {
      if (i === start + 2) {
        return null;
      }
      pipeIndex = i;
    }
    i++;
  }
  return null;
}

function hasUnescapedChar(text: string, start: number, end: number, target: string): boolean {
  let i = start;
  while (i < end) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === target) {
      return true;
    }
    i++;
  }
  return false;
}

function hasClosingTitleQuote(text: string, start: number, end: number, quote: string): boolean {
  let i = start;
  while (i < end) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === quote) {
      let j = i + 1;
      while (j < end && (text[j] === ' ' || text[j] === '\t')) {
        j++;
      }
      if (j < end && text[j] === ')') {
        return true;
      }
    }
    i++;
  }
  return false;
}

function findMarkdownLinkEnd(text: string, bracketStart: number, end: number): { labelEnd: number, linkEnd: number } | null {
  let bracketDepth = 1;
  let i = bracketStart + 1;
  while (i < end) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '[') {
      bracketDepth++;
    } else if (text[i] === ']') {
      bracketDepth--;
      if (bracketDepth === 0) {
        break;
      }
    }
    i++;
  }

  if (bracketDepth !== 0) {
    return null;
  }

  const labelEnd = i;
  if (labelEnd + 1 >= end || text[labelEnd + 1] !== '(') {
    return null;
  }

  let parenDepth = 1;
  let atDestStart = true;
  let inAngle = false;
  let inQuote: string | null = null;
  let k = labelEnd + 2;
  while (k < end) {
    if (text[k] === '\\') {
      atDestStart = false;
      k += 2;
      continue;
    }
    if (inQuote) {
      if (text[k] === inQuote) {
        inQuote = null;
      }
      k++;
      continue;
    }
    if (inAngle) {
      if (text[k] === '>') {
        inAngle = false;
      }
      k++;
      continue;
    }
    if (atDestStart && text[k] === '<' && hasUnescapedChar(text, k + 1, end, '>')) {
      atDestStart = false;
      inAngle = true;
      k++;
      continue;
    }
    if ((text[k] === '"' || text[k] === '\'') && k > labelEnd + 2 && /\s/.test(text[k - 1]) && hasClosingTitleQuote(text, k + 1, end, text[k])) {
      atDestStart = false;
      inQuote = text[k];
      k++;
      continue;
    }
    if (atDestStart && !/\s/.test(text[k])) {
      atDestStart = false;
    }
    if (text[k] === '(') {
      parenDepth++;
    } else if (text[k] === ')') {
      parenDepth--;
      if (parenDepth === 0) {
        return { labelEnd, linkEnd: k + 1 };
      }
    }
    k++;
  }

  return null;
}

function scanHeadingSegments(headerText: string, contentStart: number, contentEnd: number): HeadingSegment[] {
  const segments: HeadingSegment[] = [];
  let textStart = contentStart;
  let afterLink = false;
  let i = contentStart;

  const flushText = (end: number) => {
    if (end > textStart) {
      segments.push({ kind: 'text', start: textStart, end, inLink: false, afterLink });
    }
  };

  while (i < contentEnd) {
    if (headerText[i] === '\\' && i + 1 < contentEnd) {
      i += 2;
      continue;
    }

    const isWikiEmbed = headerText[i] === '!' && headerText.startsWith('[[', i + 1);
    if (isWikiEmbed || headerText.startsWith('[[', i)) {
      const openIndex = isWikiEmbed ? i + 1 : i;
      const wikiLink = findWikiLink(headerText, openIndex, contentEnd);
      if (wikiLink !== null) {
        flushText(i);
        if (!isWikiEmbed) {
          const innerStart = openIndex + 2;
          const innerEnd = wikiLink.linkEnd - 2;
          if (wikiLink.pipeIndex !== -1) {
            if (wikiLink.pipeIndex + 1 < innerEnd) {
              segments.push({ kind: 'text', start: wikiLink.pipeIndex + 1, end: innerEnd, inLink: true, afterLink: false });
            }
          } else {
            segments.push({ kind: 'wikiTarget', start: innerStart, end: innerEnd });
          }
          afterLink = true;
        } else {
          afterLink = false;
        }
        i = wikiLink.linkEnd;
        textStart = wikiLink.linkEnd;
        continue;
      }
    }

    const isMarkdownImage = headerText[i] === '!' && headerText[i + 1] === '[';
    if (isMarkdownImage || headerText[i] === '[') {
      const bracketStart = isMarkdownImage ? i + 1 : i;
      const link = findMarkdownLinkEnd(headerText, bracketStart, contentEnd);
      if (link !== null) {
        flushText(i);
        if (!isMarkdownImage) {
          if (bracketStart + 1 < link.labelEnd) {
            segments.push({ kind: 'text', start: bracketStart + 1, end: link.labelEnd, inLink: true, afterLink: false });
          }
          afterLink = true;
        } else {
          afterLink = false;
        }
        i = link.linkEnd;
        textStart = link.linkEnd;
        continue;
      }
    }

    i++;
  }

  flushText(contentEnd);
  return segments;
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
    for (const match of projection.text.matchAll(allHeadersRegex)) {
      // skip empty headers as there is nothing to capitalize (see https://github.com/platers/obsidian-linter/issues/1531)
      if (!match[4] || match[4].trim() == '') {
        continue;
      }

      const contentStart = match[1].length + match[2].length + match[3].length;
      const contentEnd = contentStart + match[4].length;
      const addReplacement = (startIndex: number, endIndex: number, value: string) => {
        const range = projection.editRangeToSource({ startIndex: match.index + startIndex, endIndex: match.index + endIndex });
        if (range && text.substring(range.startIndex, range.endIndex) !== value) {
          replacements.push({ ...range, value });
        }
      };

      this.collectHeadingReplacements(match, contentStart, contentEnd, options, addReplacement);
    }
    return applyNonOverlappingReplacements(text, replacements);
  }
  capitalizeHeading(text: string, options: CapitalizeHeadingsOptions): string {
    const replacements: textReplacement[] = [];
    for (const match of text.matchAll(allHeadersRegex)) {
      if (!match[4] || match[4].trim() == '') {
        continue;
      }

      const contentStart = match[1].length + match[2].length + match[3].length;
      const contentEnd = contentStart + match[4].length;
      this.collectHeadingReplacements(match, contentStart, contentEnd, options, (startIndex, endIndex, value) => {
        if (match[0].substring(startIndex, endIndex) !== value) {
          replacements.push({ startIndex: match.index + startIndex, endIndex: match.index + endIndex, value });
        }
      });
    }

    return applyNonOverlappingReplacements(text, replacements);
  }
  private collectHeadingReplacements(
    match: RegExpMatchArray,
    contentStart: number,
    contentEnd: number,
    options: CapitalizeHeadingsOptions,
    addReplacement: (startIndex: number, endIndex: number, value: string) => void,
  ): void {
    const headerText = match[0];
    const segments = scanHeadingSegments(headerText, contentStart, contentEnd);

    if (options.style === 'ALL CAPS') {
      // Case conversion can expand a character (ß -> SS). Never uppercase protected text,
      // including tokens that the old case-insensitive restore would have restored unchanged.
      for (const segment of segments) {
        if (segment.kind !== 'text') {
          continue;
        }
        let offset = segment.start;
        for (const character of headerText.slice(segment.start, segment.end)) {
          addReplacement(offset, offset + character.length, character.toUpperCase());
          offset += character.length;
        }
      }
      return;
    }

    // Match the existing non-ALL-CAPS whitespace normalization outside links without altering spaces inside link labels.
    if (match[1].length > 0) {
      addReplacement(0, match[1].length, '');
    }
    addReplacement(match[1].length + match[2].length, contentStart, ' ');
    if (match[5]) {
      const closingHashOffset = match[5].indexOf('#');
      addReplacement(contentEnd, contentEnd + closingHashOffset, ' ');
    }

    const capitalizeJustFirstLetter = options.style === 'First letter';
    const startingCustomRegexGroup = !options.startingWordIgnoreCharacters ? '' : `[${escapeRegExp(options.startingWordIgnoreCharacters)}]?`;
    const endingCustomRegexGroup = !options.endingWordIgnoreCharacters ? '' : `[${escapeRegExp(options.endingWordIgnoreCharacters)}]*`;
    const wordRegex = new RegExp(`^${startingCustomRegexGroup}[\\p{L}’'-]{1,}${endingCustomRegexGroup}$`, 'u');
    const keepCasing = options.ignoreWords;
    const ignoreShortWords = options.lowercaseWords;
    const isWordToken = (token: string): boolean => Boolean(token.match(wordRegex)) && token !== '-' && token !== '\'';

    let firstWord = true;
    let stopCapitalizingWords = false;
    for (const segment of segments) {
      const segmentText = headerText.slice(segment.start, segment.end);
      if (segment.kind === 'wikiTarget') {
        if (!stopCapitalizingWords && segmentText.split(/[\s/#^]+/).some((part) => isWordToken(part))) {
          firstWord = false;
          if (options.ignoreCasedWords && capitalizeJustFirstLetter) {
            stopCapitalizingWords = true;
          }
        }
        continue;
      }

      if (!segment.inLink) {
        for (const wsMatch of segmentText.matchAll(/\s+/g)) {
          const wsStart = segment.start + wsMatch.index;
          const wsEnd = wsStart + wsMatch[0].length;
          addReplacement(wsStart, wsEnd, wsEnd === headerText.length ? '' : ' ');
        }
      }

      if (stopCapitalizingWords) {
        continue;
      }

      for (const tokenMatch of segmentText.matchAll(whitespaceSplitterRegex)) {
        if (segment.afterLink && tokenMatch.index === 0) {
          continue;
        }

        const word = tokenMatch[0];
        // based on https://stackoverflow.com/a/62032796 "/\p{L}/u" accounts for all unicode letters across languages
        if (!isWordToken(word)) {
          continue;
        }

        let indexToCapitalize = 0;
        if (word.length > 1 && options.startingWordIgnoreCharacters?.includes(word[0])) {
          indexToCapitalize = 1;
        }

        const ignoreCasedWord = options.ignoreCasedWords && word !== word.toLowerCase();
        const keepWordCasing = ignoreCasedWord || keepCasing.includes(word);
        if (!keepWordCasing) {
          let updatedWord = word.toLowerCase();
          const ignoreWord = ignoreShortWords.includes(updatedWord);
          if ((!ignoreWord && !capitalizeJustFirstLetter) || firstWord === true) {
            if (indexToCapitalize === 0) {
              updatedWord = updatedWord[0].toUpperCase() + updatedWord.slice(1);
            } else {
              updatedWord = updatedWord[0] + updatedWord[indexToCapitalize].toUpperCase() + updatedWord.slice(indexToCapitalize + 1);
            }
          }

          if (updatedWord !== word) {
            const wordStart = segment.start + tokenMatch.index;
            addReplacement(wordStart, wordStart + word.length, updatedWord);
          }
        }

        firstWord = false;

        // if the user wants to keep casing and capitalize just the first letter then there is no need to lowercase any other word after the first word
        if (options.ignoreCasedWords && capitalizeJustFirstLetter) {
          stopCapitalizingWords = true;
          break;
        }
      }
    }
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

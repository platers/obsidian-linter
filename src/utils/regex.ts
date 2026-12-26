import { getAllTablesInText } from './mdast';
import { ProtectedRanges } from './protected-ranges';
import { makeSureContentHasEmptyLinesAddedBeforeAndAfter, replaceTextRanges, textReplacement, unescapeMarkdownSpecialCharacters } from './strings';

// Useful regexes
export const allHeadersRegex = /^([ \t]*)(#+)([ \t]+)([^\n\r]*?)([ \t]+#+)?$/gm;
export const fencedRegexTemplate = '^XXX\\.*?\n(?:((?:.|\n)*?)\n)?XXX(?=\\s|$)$';
export const yamlRegex = /^---\n((?:(((?!---)(?:.|\n)*?)\n)?))---(?=\n|$)/;
export const backtickBlockRegexTemplate = fencedRegexTemplate.replaceAll('X', '`');
export const tildeBlockRegexTemplate = fencedRegexTemplate.replaceAll('X', '~');
export const indentedBlockRegex = '^((\t|( {4})).*\n)+';
export const codeBlockRegex = new RegExp(`${backtickBlockRegexTemplate}|${tildeBlockRegexTemplate}|${indentedBlockRegex}`, 'gm');
// based on https://stackoverflow.com/a/26010910/8353749
export const wikiLinkRegex = /(!?)\[{2}([^\][\n|]+)(\|([^\][\n|]+))?(\|([^\][\n|]+))?\]{2}/g;
// based on https://davidwells.io/snippets/regex-match-markdown-links
export const genericLinkRegex = /(!?)\[([^[]*)\](\(.*\))/g;
const headerLinkRegex = new RegExp(`${wikiLinkRegex.source}|${genericLinkRegex.source}`, 'g');
// based on https://help.obsidian.md/Editing+and+formatting/Tags#Tag+format
// the lookahead enforces "tags must contain at least one non-numerical character", so `#1984` is not a tag while `#y1984` is
export const tagWithLeadingWhitespaceRegex = /(\s|^)(#(?=\d*[\p{L}\-_/\p{Emoji_Presentation}])[\p{L}\-_\d/\p{Emoji_Presentation}]+)/gu;
export const tagContentRegex = /^(?=\d*[\p{L}\-_/\p{Emoji_Presentation}])[\p{L}\-_\d/\p{Emoji_Presentation}]+$/u;
export const obsidianMultilineCommentRegex = /^%%\n[^%]*\n%%/gm;
export const wordSplitterRegex = /[,\s]+/;
export const whitespaceSplitterRegex = /\S+/g;
export const ellipsisRegex = /(\. ?){2}\./g;
export const lineStartingWithWhitespaceOrBlockquoteTemplate = `\\s*(>\\s*)*`;
export const emptyLineMathBlockquoteRegex = /^ {0,3}(>( |\t)*)+\$*?$/m;
export const startsWithBlockquote = /^\s*(>\s*)+/m;
export const tableSeparator = /(\|? *:?-{1,}:? *\|?)(\| *:?-{1,}:? *\|?)*( |\t)*$/gm;
export const tableStartingPipe = /^(((?:>[ \t]*)+)|([ ]{0,3}))\|/m;
export const tableRow = /[^\n]*?\|[^\n]*?(\n|$)/m;
// based on https://gist.github.com/skeller88/5eb73dc0090d4ff1249a
export const simpleURIRegex = /(([a-z\-0-9]+:)\/{2,3})([^\s/?#]*[^\s")'.?!/]|[/])?(([/?#][^\s")']*[^\s")'.?!])|[/])?/gi;
// generated from https://github.com/spamscanner/url-regex-safe using strict: true, returnString: true, and re2: false as options
export const urlRegex = /(?:(?:(?:[a-z]+:)?\/\/)|www\.)(?:localhost|(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?:(?:[a-fA-F\d]{1,4}:){7}(?:[a-fA-F\d]{1,4}|:)|(?:[a-fA-F\d]{1,4}:){6}(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|:[a-fA-F\d]{1,4}|:)|(?:[a-fA-F\d]{1,4}:){5}(?::(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,2}|:)|(?:[a-fA-F\d]{1,4}:){4}(?:(?::[a-fA-F\d]{1,4}){0,1}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,3}|:)|(?:[a-fA-F\d]{1,4}:){3}(?:(?::[a-fA-F\d]{1,4}){0,2}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,4}|:)|(?:[a-fA-F\d]{1,4}:){2}(?:(?::[a-fA-F\d]{1,4}){0,3}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,5}|:)|(?:[a-fA-F\d]{1,4}:){1}(?:(?::[a-fA-F\d]{1,4}){0,4}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,6}|:)|(?::(?:(?::[a-fA-F\d]{1,4}){0,5}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,7}|:)))(?:%[0-9a-zA-Z]{1,})?|(?:(?:[a-z0-9][-_]*)*[a-z0-9]+)(?:\.(?:[a-z0-9]-*)*[a-z0-9]+)*(?:\.(?:[a-z]{2,})))(?::\d{2,5})?(?:(?:[/?#][a-z0-9-_%/&=?$.+~:!*‘(,#@]*[a-z0-9-%_/$+~:!*‘(,])|[/])?/gi;
export const pasteUrlRegex = new RegExp('^' + urlRegex.source + '$', 'si');
export const anchorTagRegex = /<a[\s]+([^>]+)>((?:.(?!<\/a>))*.)<\/a>/g;
export const wordRegex = /[\p{L}\p{N}\p{Pc}\p{M}\-'’`]+/gu;
// regex from https://stackoverflow.com/a/26128757/8353749
export const htmlEntitiesRegex = /&[^\s]+;$/mi;

export const customIgnoreAllStartIndicator = generateHTMLLinterCommentWithSpecificTextAndWhitespaceRegexMatch(true);
export const customIgnoreAllEndIndicator = generateHTMLLinterCommentWithSpecificTextAndWhitespaceRegexMatch(false);

export const smartDoubleQuoteRegex = /[“”„«»]/g;
export const smartSingleQuoteRegex = /[‘’‚‹›]/g;

export const templaterCommandRegex = /<%[^]*?%>/g;
// checklist regex
export const checklistBoxIndicator = '\\[.\\]';
export const checklistBoxStartsTextRegex = new RegExp(`^${checklistBoxIndicator}`);
export const indentedOrBlockquoteNestedChecklistIndicatorRegex = new RegExp(`^${lineStartingWithWhitespaceOrBlockquoteTemplate}- ${checklistBoxIndicator} `);
export const nonBlockquoteChecklistRegex = new RegExp(`^\\s*- ${checklistBoxIndicator} `);

export const startsWithListMarkerRegex = new RegExp(`^\\s*(- |\\* |\\+ |\\d+[.)] |- (${checklistBoxIndicator}) )`, 'm');

export const footnoteDefinitionIndicatorAtStartOfLine = /^(\[\^[^\]]*\]) ?([,.;!:?])/gm;
export const calloutTypeRegex = /^ ?\[![^\s]*\]/m;
export const calloutRegex = /^(>\s*)+\[![^\s]*\]/m;
export const codeBlockBlockquoteRegex = /^\n?(>\s*)+((```)|(~~~))/m;

export const unicodeLetterRegex = /\p{L}/u;
// make sure to account for lines that are purely whitespace as well https://stackoverflow.com/a/3873354/8353749
// make sure that the match ends in a newline
export const multipleBlankLinesRegex = /(\n([\t\v\f\r \u00a0\u2000-\u200b\u2028-\u2029\u3000]+)?){2,}\n/g;

export const hanCharacterOrCommonChinesePunctuationRegex = /\p{Script=Han}|[，。！？；：、（）［］【】「」『』“”‘’《》〈〉〔〕〖〗〘〙〚〛…—～￥﹁﹂﹃﹄﹏]/u;

// https://stackoverflow.com/questions/38866071/javascript-replace-method-dollar-signs
// Important to use this for any regex replacements where the replacement string
// could have user constructed dollar signs in it
export function escapeDollarSigns(str: string): string {
  return str.replace(/\$/g, '$$$$');
}

// https://stackoverflow.com/questions/3446170/escape-string-for-use-in-javascript-regex
export function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // $& means the whole matched string
}

/**
 * Removes spaces from around the wiki link text
 * @param {string} text The text to remove the space from around wiki link text
 * @param {ProtectedRanges} protectedRanges The regions whose wiki links must be left alone
 * @return {string} The text without space around wiki link link text
 */
export function removeSpacesInWikiLinkText(text: string, protectedRanges: ProtectedRanges): string {
  const replacements: textReplacement[] = [];
  for (const match of text.matchAll(wikiLinkRegex)) {
    const separatorIndex = match[0].indexOf('|');
    // only the opening of the link is guarded, because the text of a link may contain inline code and still need trimming
    if (separatorIndex === -1 || protectedRanges.isProtected(match.index, match.index + separatorIndex)) {
      continue;
    }

    const startIndex = match.index + separatorIndex + 1;
    const endIndex = match.index + match[0].length - 2;
    replacements.push({ startIndex, endIndex, value: text.substring(startIndex, endIndex).trim() });
  }

  return replaceTextRanges(text, replacements);
}

/**
 * Makes sure to add a blank line before and after tables except before a table that is on the first line of the text.
 * @param {string} text The text to make sure it has an empty line before and after tables
 * @return {string} The text with an empty line before and after tables unless the table starts off the file
 */
export function ensureEmptyLinesAroundTables(text: string): string {
  const tablePositions = getAllTablesInText(text);
  if (tablePositions.length === 0) {
    return text;
  }

  for (const tablePosition of tablePositions) {
    text = makeSureContentHasEmptyLinesAddedBeforeAndAfter(text, tablePosition.startIndex, tablePosition.endIndex);
  }

  return text;
}

/**
 * Gets the first header one's text from the string provided making sure to convert any links to their display text.
 * @param {string} text - The text to have get the first header one's text from.
 * @param {ProtectedRanges} protectedRanges The regions whose headings must not be used. Any of them inside the heading's text is kept verbatim.
 * @return {string} The text for the first header one if present or an empty string.
 */
export function getFirstHeaderOneText(text: string, protectedRanges: ProtectedRanges): string {
  const result = [...text.matchAll(/^#[^\S\r\n\u2028\u2029]+(.*)/gm)].find((match) => {
    // Protect the marker, not its text: a heading may contain tags or other ignored constructs.
    return !protectedRanges.isProtected(match.index, match.index + match[0].length - match[1].length);
  });
  if (result && result[1]) {
    const headerStart = result.index + result[0].length - result[1].length;
    // Unescapes the source between two offsets, leaving what the caller protects (inline code, for example) as written.
    const unescapeUnprotected = (startIndex: number, endIndex: number): string => {
      let unescaped = '';
      for (const range of protectedRanges.overlappingRanges(startIndex, endIndex)) {
        const rangeStart = Math.max(range.startIndex, startIndex);
        const rangeEnd = Math.min(range.endIndex, endIndex);
        unescaped += unescapeMarkdownSpecialCharacters(text.substring(startIndex, rangeStart)) + text.substring(rangeStart, rangeEnd);
        startIndex = rangeEnd;
      }

      return unescaped + unescapeMarkdownSpecialCharacters(text.substring(startIndex, endIndex));
    };

    let headerText = '';
    let copiedUpTo = headerStart;
    const linkRegex = new RegExp(headerLinkRegex);
    let match: RegExpExecArray | null;
    while ((match = linkRegex.exec(result[1])) !== null) {
      const linkStart = headerStart + match.index;
      // a link that starts in a protected range, such as inline code, is literal text, and a real link may start inside its match
      if (protectedRanges.isProtected(linkStart, linkStart + 1)) {
        linkRegex.lastIndex = match.index + 1;
        continue;
      }

      const [, wikiEmbed, wikiTarget, wikiAlias, , , , markdownEmbed, markdownLabel] = match;
      let displayStart: number;
      let displayText: string;
      if (wikiTarget != null) {
        displayStart = linkStart + wikiEmbed.length + 2;
        displayText = wikiTarget;
        if (wikiAlias != null) {
          displayStart += wikiTarget.length + 1;
          displayText = wikiAlias.substring(1);
        }
      } else {
        displayStart = linkStart + markdownEmbed.length + 1;
        displayText = markdownLabel;
      }

      headerText += unescapeUnprotected(copiedUpTo, linkStart) + unescapeUnprotected(displayStart, displayStart + displayText.length);
      copiedUpTo = linkStart + match[0].length;
    }

    return headerText + unescapeUnprotected(copiedUpTo, headerStart + result[1].length);
  }

  return '';
}

export function matchTagRegex(text: string): string[] {
  return [...text.matchAll(tagWithLeadingWhitespaceRegex)].map((match) => match[2]);
}

export function generateHTMLLinterCommentWithSpecificTextAndWhitespaceRegexMatch(isStart: boolean): RegExp {
  const regexTemplate = '(?:<!-{2,}|%%) *linter-{ENDING_TEXT} *(?:-{2,}>|%%)';
  let endingText = '';

  if (isStart) {
    endingText += 'disable';
  } else {
    endingText += 'enable';
  }

  return new RegExp(regexTemplate.replace('{ENDING_TEXT}', endingText), 'g');
}

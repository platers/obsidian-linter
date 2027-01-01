import { visit } from 'unist-util-visit';
import type { Position, Point } from 'unist';
import type { Heading, ListItem, Nodes, Parent, Root, Text } from 'mdast';
import { ProtectedRanges } from './protected-ranges';
import { makeSureContentHasEmptyLinesAddedBeforeAndAfter, replaceTextBetweenStartAndEndWithNewValue, replaceTextRanges, textReplacement, getStartOfLineIndex, getStartOfLineWhitespaceOrBlockquoteLevel } from './strings';
import { genericLinkRegex, tableRow, tableSeparator, tableStartingPipe, customIgnoreAllStartIndicator, customIgnoreAllEndIndicator, footnoteDefinitionIndicatorAtStartOfLine, emptyLineMathBlockquoteRegex, startsWithBlockquote, startsWithListMarkerRegex, calloutTypeRegex, hanCharacterOrCommonChinesePunctuationRegex, escapeRegExp } from './regex';
import { gfmFootnote } from 'micromark-extension-gfm-footnote';
import { frontmatter } from 'micromark-extension-frontmatter';
import { frontmatterFromMarkdown } from 'mdast-util-frontmatter';
import { combineExtensions } from 'micromark-util-combine-extensions';
import { math } from 'micromark-extension-math';
import { mathFromMarkdown } from 'mdast-util-math';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { LRUCache } from 'lru-cache';
import { countInstances } from './strings';
import { getTextInLanguage } from '../lang/helpers';
import { DocumentProjection } from './document-projection';
import { TextRange } from './ignore-types';
import { applyNonOverlappingReplacements, getEditsBetween } from './text-edits';
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal';
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal';

type ParsedText = {
  text: string,
  ast: Root,
  positionsByType: Map<string, Position[]>,
  // Zero means positions have not been collected; even an empty tree has a root node.
  treeBytes: number,
}

// Node 24 --expose-gc, five GCs per sample: 1KiB/50KiB/859,811-character fixture
// retained 20.9KB/564KB/11.03MB per parse, including the lazily collected positions.
// Releasing all 15 fixture parses freed 188.56MB (12.57MB/entry, including source
// strings). Round that ~14.6 bytes/character up to 16, with 8KiB of fixed overhead.
// Source length alone misses dense markdown: 50KiB of '*a* ' retained 11.05MB for
// 38,402 nodes (~288 bytes/node). Reserve 384 bytes/node plus UTF-16 string storage
// when that is larger. Accumulate it during the existing position-collection walk,
// not during set(): AST-only callers keep the provisional source-length estimate.
// These are conservative heap estimates, not engine-independent object sizes.
const LRU = new LRUCache<string, ParsedText>({
  maxSize: 64 * 1024 * 1024,
  maxEntrySize: 16 * 1024 * 1024,
  sizeCalculation: (parsedText) => 8192 + Math.max(16 * parsedText.text.length, parsedText.treeBytes),
});

const nodeStringFields = ['value', 'lang', 'meta', 'url', 'title', 'alt', 'identifier', 'label'] as const;

type PositionPlusEmptyIndicator = {
  position: Position,
  isEmpty: boolean,
}

type PositionPlusText = {
  position: Position,
  text: string,
}

export enum MDAstTypes {
  Link = 'link',
  Footnote = 'footnoteDefinition',
  Paragraph = 'paragraph',
  Italics = 'emphasis',
  Bold = 'strong',
  ListItem = 'listItem',
  Code = 'code',
  InlineCode = 'inlineCode',
  Image = 'image',
  List = 'list',
  Blockquote = 'blockquote',
  HorizontalRule = 'thematicBreak',
  Html = 'html',
  Heading = 'heading',
  Text = 'text',
  // math types
  Math = 'math',
  InlineMath = 'inlineMath',
}

export enum OrderListItemStyles {
  Ascending = 'ascending',
  Lazy = 'lazy',
  Preserve = 'preserve',
}

export enum OrderListItemEndOfIndicatorStyles {
  Period = '.',
  Parenthesis = ')',
}

export enum UnorderedListItemStyles {
  Plus = '+',
  Dash = '-',
  Asterisk = '*',
  Consistent = 'consistent',
}

export enum LineBreakIndicators {
  TwoSpaces = '  ',
  LineBreakHtmlNotXml = '<br>',
  LineBreakHtml = '<br/>',
  Backslash = '\\',
}

function parseMarkdownToAST(text: string): Root {
  return fromMarkdown(text, {
    extensions: [combineExtensions([gfmFootnote(), gfmAutolinkLiteral(), frontmatter(['yaml'])]), math()],
    mdastExtensions: [[
      gfmFootnoteFromMarkdown(),
      gfmAutolinkLiteralFromMarkdown(),
      frontmatterFromMarkdown(['yaml']),
    ],
    mathFromMarkdown(),
    ],
  });
}

function parseText(text: string): ParsedText {
  // Keyed on the document itself rather than a hash of it. Hashing read all 866KB of a large
  // document every time it was looked up, and the engine already keeps a string's hash on the
  // string once it has been used as a key. It also removes the exact comparison a hash needed to
  // guard against a collision handing back another document's tree.
  const cached = LRU.get(text);
  if (cached) {
    return cached;
  }

  const ast = parseMarkdownToAST(text);

  const parsedText = { text, ast, positionsByType: new Map<string, Position[]>(), treeBytes: 0 };
  // Oversized entries are not stored; the caller still gets this parse, and the next
  // lookup simply parses again. No AST or Position objects are changed by eviction.
  LRU.set(text, parsedText);

  return parsedText;
}

function parseTextToAST(text: string): Root {
  return parseText(text).ast;
}

/**
 * Gets the positions of the given element type in the given text.
 * @param {string} type - The element type to get positions for
 * @param {string} text - The markdown text
 * @return {Position[]} The positions of the given element type in the given text
 */
export function getPositions(type: MDAstTypes, text: string): Position[] {
  const parsedText = parseText(text);
  collectEveryTypesPositions(parsedText);

  let positions = parsedText.positionsByType.get(type);
  if (positions === undefined) {
    // a type left out of the walk above, which is only worth doing for one nothing asks for
    positions = [];
    visit(parsedText.ast, type as string, (node) => {
      positions.push(node.position);
    });

    positions.sort((a, b) => b.start.offset - a.start.offset);
    parsedText.positionsByType.set(type, positions);
  }

  // callers are free to mutate the returned array, so the cached one is never handed out directly
  return positions.slice();
}

function getDefinitionUrlPositions(text: string): Position[] {
  const parsedText = parseText(text);
  collectEveryTypesPositions(parsedText);

  const type = 'definition';

  let positions = parsedText.positionsByType.get(type);
  if (positions === undefined) {
    // a type left out of the walk above, which is only worth doing for one nothing asks for
    positions = [];
    visit(parsedText.ast, 'definition', (node) => {
      if (node.position && node.url && !node.url.match(genericLinkRegex)) {
        // build the new url index here
        const url = node.url;
        const startIndex = text.substring(node.position.start.offset, node.position.end.offset).indexOf(url);
        // the line and column may not be exactly right if definitions can be multiline, but I am not really worried about that, since all that needs to be right for my purposes here are the offests
        const startPoint = {
          line: node.position.start.line,
          column: node.position.start.column + startIndex,
          offset: node.position.start.offset + startIndex,
        };
        positions.push({
          start: startPoint,
          end: {
            line: startPoint.line,
            column: startPoint.column + url.length,
            offset: startPoint.offset + url.length,
          }
        });
      }
    });

    positions.sort((a, b) => b.start.offset - a.start.offset);
    parsedText.positionsByType.set(type, positions);
  }

  // callers are free to mutate the returned array, so the cached one is never handed out directly
  return positions.slice();
}

/**
 * Walks the tree once, collecting the positions of every element type the rules can ask for.
 *
 * Walking it for one type at a time was the single largest cost of linting a large document: the
 * ignore types a rule declares were collected together, but the types the helpers ask for
 * directly, paragraphs, list items and footnote definitions among them, were not, so each of those
 * walked the whole tree again. A walk costs about the same regardless of what is collected during it, so
 * everything is collected on the first one and every later request is a lookup.
 * @param {ParsedText} parsedText The parsed document to collect the positions of
 */
function collectEveryTypesPositions(parsedText: ParsedText): void {
  if (parsedText.treeBytes !== 0) {
    return;
  }

  // Text is left out deliberately. Nothing asks getPositions for it, and a document has a text node
  // for every run of words in it, so collecting and sorting them costs more than the walk it saves.
  const everyType = Object.values(MDAstTypes).filter((type) => type !== MDAstTypes.Text);
  const positionsByType = new Map<string, Position[]>();
  for (const type of everyType) {
    positionsByType.set(type, []);
  }

  let treeBytes = 2 * parsedText.text.length;
  let originalTreeBytesForNode: number;
  // Account for every node, including text, without collecting additional position types.
  visit(parsedText.ast, (node: Nodes & Partial<Record<(typeof nodeStringFields)[number], unknown>>, index: number, parent: Parent) => {
    originalTreeBytesForNode = treeBytes;
    treeBytes += 384;
    for (const field of nodeStringFields) {
      const value = node[field];
      if (typeof value === 'string') {
        treeBytes += 2 * value.length;
      }
    }

    // there seems to be a bug in the fromMarkdown logic somewhere where it is making some links and paragraphs lack position info, so we will try to reconstruct that info for links because otherwise we fail to handle links properly
    node.position = node.position ?? reconstructNodePosition(node, parent, index, parsedText.text);
    if (!node.position) {
      // for now, this is not a scenario we can fix, so we will ignore this
      // we may need to revisit this and see about creating a better long term fix
      // added due to https://github.com/platers/obsidian-linter/issues/1633
      treeBytes = originalTreeBytesForNode;
      return;
    }

    positionsByType.get(node.type)?.push(node.position);
  });

  for (const [type, positions] of positionsByType) {
    // descending by start, which is the order every caller of getPositions relies on
    positions.sort((a, b) => b.start.offset - a.start.offset);
    parsedText.positionsByType.set(type, positions);
  }

  parsedText.treeBytes = treeBytes;
  if (LRU.peek(parsedText.text) === parsedText) {
    // set() with the same object does not refresh its recorded size. Reinsert only
    // our own live entry; evicted or initially oversized parses must not be resurrected.
    // If the density-aware charge exceeds maxEntrySize, the caller still gets its positions.
    LRU.delete(parsedText.text);
    LRU.set(parsedText.text, parsedText);
  }
}

function getNodeText(node: Nodes): string | undefined {
  if (node.type === 'text') {
    return node.value;
  }

  if (node.type === 'link') {
    return node.children
      .map(getNodeText)
      .filter((value): value is string => value !== undefined)
      .join('');
  }

  return undefined;
}

function reconstructNodePosition(node: Nodes, parent: Parent | undefined, index: number | undefined, text: string): Position | undefined {
  if (!parent?.position || index === undefined) {
    return undefined;
  }

  const nodeText = getNodeText(node);

  if (!nodeText) {
    return undefined;
  }

  // Everything between the parent's boundaries is the search space.
  const parentStart = parent.position.start.offset;
  const parentEnd = parent.position.end.offset;
  const source = text.slice(parentStart, parentEnd);

  // Find the source corresponding to this node by accounting for all
  // preceding siblings, whether or not they have positions.
  let cursor = 0;

  for (let i = 0; i < index; i++) {
    const siblingText = getNodeText(parent.children[i]);

    if (!siblingText) {
      continue;
    }

    const siblingOffset = source.indexOf(siblingText, cursor);

    if (siblingOffset === -1) {
      return undefined;
    }

    cursor = siblingOffset + siblingText.length;
  }

  const nodeOffset = source.indexOf(nodeText, cursor);

  if (nodeOffset === -1) {
    return undefined;
  }

  const startOffset = parentStart + nodeOffset;
  const endOffset = startOffset + nodeText.length;

  return {
    start: offsetToPoint(text, startOffset),
    end: offsetToPoint(text, endOffset),
  };
}

function offsetToPoint(text: string, offset: number): Point {
  let line = 1;
  let column = 1;

  for (let i = 0; i < offset; i++) {
    if (text[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }

  return { line, column, offset };
}

/**
 * Gets the positions of the list item text in the given text.
 * @param {string} text - The markdown text
 * @param {boolean} includeEmptyNodes - Whether or not empty list items should be
 * returned to be handled by the calling function
 * @return {PositionPlusEmptyIndicator[]} The positions of the list item text in the given text
 * with a status as to whether or not they are empty
 */
export function getListItemTextPositions(text: string, includeEmptyNodes: boolean = false): PositionPlusEmptyIndicator[] {
  const ast = parseTextToAST(text);
  const positions: PositionPlusEmptyIndicator[] = [];
  visit(ast, MDAstTypes.ListItem as ListItem['type'], (node) => {
    if (node.children.length === 0) {
      if (includeEmptyNodes) {
        positions.push({
          position: node.position,
          isEmpty: true,
        });
      }

      return;
    }

    for (const childNode of node.children) {
      if (childNode.type === (MDAstTypes.Paragraph as string)) {
        positions.push({
          position: childNode.position,
          isEmpty: false,
        });
      }
    }
  });

  // Sort positions by start position in reverse order
  positions.sort((a, b) => b.position.start.offset - a.position.start.offset);
  return positions;
}

export function getHeaderTextPositions(text: string): PositionPlusText[] {
  const ast = parseTextToAST(text);
  const positions: PositionPlusText[] = [];
  visit(ast, MDAstTypes.Heading as Heading['type'], (node) => {
    if (node.children.length === 0) {
      return;
    }

    for (const childNode of node.children) {
      if (childNode.type === (MDAstTypes.Text as Text['type'])) {
        positions.push({
          position: childNode.position,
          text: childNode.value,
        });
      }
    }
  });

  // Sort positions by start position in reverse order
  positions.sort((a, b) => b.position.start.offset - a.position.start.offset);
  return positions;
}

// mdast helper methods

/**
 * Gets the last index of the footnote key in the text at or before the provided index ignoring case since footnote keys are case-insensitive.
 * @param {string} text The text to search
 * @param {string} footnoteKey The footnote key to search for (e.g. `[^key]`)
 * @param {number} fromIndex The last index the footnote key is allowed to start at
 * @return {number} The index of the footnote key or -1 if it was not found
 */
function lastIndexOfFootnoteKey(text: string, footnoteKey: string, fromIndex: number): number {
  const footnoteKeyRegex = new RegExp(escapeRegExp(footnoteKey), 'gi');
  let lastIndex = -1;
  let match: RegExpExecArray | null;
  while ((match = footnoteKeyRegex.exec(text)) !== null && match.index <= fromIndex) {
    lastIndex = match.index;
    footnoteKeyRegex.lastIndex = match.index + 1;
  }

  return lastIndex;
}

/**
 * Moves footnote declarations to the end of the document.
 * @param {string} text The text to move footnotes in
 * @param {boolean} includeBlankLinesBetweenFootnotes Whether to have a blank line between footnotes
 * @param {ProtectedRanges} protectedRanges The regions hidden from definition and reference discovery
 * @return {string} The text with footnote declarations moved to the end
 */
export function moveFootnotesToEnd(text: string, includeBlankLinesBetweenFootnotes: boolean, protectedRanges: ProtectedRanges): string {
  // A definition may contain protected content; only its marker must be visible to discover it.
  const positions: Position[] = getPositions(MDAstTypes.Footnote, text).filter((position) => {
    return !protectedRanges.isProtected(position.start.offset, text.indexOf(']', position.start.offset) + 2);
  });
  let footnotes: string[] = [];

  type footnoteKeyInfo = {
    key: string,
    referencePositions: number[], // last instance to first instance in file
    footnotesReferencingKey: string[], // last instance to first instance in file
  };

  const footnoteKeyToFootnoteKeyInfo = new Map<string, footnoteKeyInfo>();
  const mapOfFootnoteToFootnoteReferenceIndex = new Map<string, number>();

  const getAllReferencePositionsForFootnote = function (text: string, footnote: string, startOfFootnoteReferenceSearch: number): void {
    const footnoteReference = footnote.match(/\[\^.*?\]/)[0];
    const normalizedFootnoteReference = footnoteReference.toLowerCase();

    if (footnoteKeyToFootnoteKeyInfo.has(normalizedFootnoteReference)) {
      const keyInfo = footnoteKeyToFootnoteKeyInfo.get(normalizedFootnoteReference);
      keyInfo.footnotesReferencingKey.push(footnote);

      footnoteKeyToFootnoteKeyInfo.set(normalizedFootnoteReference, keyInfo);

      return;
    }

    let footnoteReferenceLocation: number;
    const footnoteReferenceLocations: number[] = [];
    do {
      if (startOfFootnoteReferenceSearch < 0) {
        break;
      }
      footnoteReferenceLocation = lastIndexOfFootnoteKey(text, footnoteReference, startOfFootnoteReferenceSearch);
      if (footnoteReferenceLocation === -1) {
        continue;
      }

      if (!protectedRanges.isProtected(footnoteReferenceLocation, footnoteReferenceLocation + footnoteReference.length)) {
        footnoteReferenceLocations.push(footnoteReferenceLocation);
      }

      startOfFootnoteReferenceSearch = footnoteReferenceLocation - 1;
    } while (footnoteReferenceLocation > 0);

    const keyInfo: footnoteKeyInfo = {
      key: footnoteReference,
      referencePositions: footnoteReferenceLocations,
      footnotesReferencingKey: [footnote],
    };

    footnoteKeyToFootnoteKeyInfo.set(normalizedFootnoteReference, keyInfo);
  };

  // Finish discovery before removing anything: protected ranges describe the original document.
  for (const position of positions) {
    const footnote = text.substring(position.start.offset, position.end.offset);
    footnotes.push(footnote);
    getAllReferencePositionsForFootnote(text, footnote, position.start.offset - 1);
  }

  for (const position of positions) {
    // Remove the newline after the footnote if it exists
    if (position.end.offset < text.length && text[position.end.offset] === '\n') {
      text = text.substring(0, position.end.offset) + text.substring(position.end.offset + 1);
    }
    // Remove the newline after the footnote if it exists
    if (position.end.offset < text.length && text[position.end.offset] === '\n') {
      text = text.substring(0, position.end.offset) + text.substring(position.end.offset + 1);
    }
    text = text.substring(0, position.start.offset) + text.substring(position.end.offset);
  }

  for (const footnoteData of footnoteKeyToFootnoteKeyInfo) {
    const keyInfo = footnoteData[1];
    // we need to offset the index to pull from for the footnote based on the difference in the amount of keys present, but make sure it is >= 0
    let offset = keyInfo.referencePositions.length - keyInfo.footnotesReferencingKey.length;
    offset = offset >= 0 ? offset : 0; // this allows us to properly hit not found error messages
    let index = 0;
    for (const footnote of keyInfo.footnotesReferencingKey) {
      if (index + offset >= keyInfo.referencePositions.length) {
        throw new Error(getTextInLanguage('logs.missing-footnote-error-message').replace('{FOOTNOTE}', footnote));
      }

      mapOfFootnoteToFootnoteReferenceIndex.set(footnote, keyInfo.referencePositions[offset + index++]);
    }
  }

  // Sort the footnotes into the order of their references in the text
  footnotes = footnotes.sort((f1: string, f2: string) => {
    return mapOfFootnoteToFootnoteReferenceIndex.get(f1) - mapOfFootnoteToFootnoteReferenceIndex.get(f2);
  });

  // Add the footnotes to the end of the document
  if (footnotes.length > 0) {
    text = text.trimEnd();
  }
  let whitespaceBetweenFootnotes = '\n';
  if (includeBlankLinesBetweenFootnotes) {
    whitespaceBetweenFootnotes = '\n\n';
  } else if (footnotes.length > 0) {
    text += '\n';
  }

  for (const footnote of footnotes) {
    text += whitespaceBetweenFootnotes + footnote;
  }

  return text;
}

/**
 * Re-indexes the footnotes in the document making sure that they increase in number from 1 on up.
 * @param {string} text - The text to re-index the footnotes in.
 * @param {ProtectedRanges} protectedRanges The regions hidden from definition and reference discovery
 * @return {string} The text with footnotes re-indexed.
 */
export function reIndexFootnotes(text: string, protectedRanges: ProtectedRanges): string {
  const positions: Position[] = getPositions(MDAstTypes.Footnote, text).filter((position) => {
    return !protectedRanges.isProtected(position.start.offset, text.indexOf(']', position.start.offset) + 2);
  });
  const footnotes: string[] = [];

  type keyInfo = {
    key: string,
    position: number,
  }

  const footnoteToFootnoteKey = new Map<string, string>();
  const oldKeyToNewKey = new Map<string, string>();
  const footnoteReferenceLocationInfo: keyInfo[] = [];
  const footnoteKeys = new Set<string>();

  const getAllFootnoteReferences = function (text: string, footnote: string, startOfFootnoteReferenceSearch: number): void {
    const footnoteReference = footnote.match(/\[\^.*?\]/)[0];
    footnoteToFootnoteKey.set(footnote, footnoteReference);

    const footnoteKeyAlreadyUsed = footnoteKeys.has(footnoteReference.toLowerCase());
    if (footnoteKeyAlreadyUsed && footnotes.includes(footnote)) {
      return;
    } else if (footnoteKeyAlreadyUsed) {
      throw new Error(getTextInLanguage('logs.too-many-footnotes-error-message').replace('{FOOTNOTE_KEY}', footnoteReference));
    }

    let footnoteReferenceLocation: number;
    do {
      footnoteReferenceLocation = lastIndexOfFootnoteKey(text, footnoteReference, startOfFootnoteReferenceSearch);
      if (footnoteReferenceLocation === -1) {
        continue;
      }

      if (!protectedRanges.isProtected(footnoteReferenceLocation, footnoteReferenceLocation + footnoteReference.length) &&
        (footnoteReferenceLocation + footnote.length > text.length || text.substring(footnoteReferenceLocation, footnoteReferenceLocation + footnote.length) !== footnote)) {
        footnoteReferenceLocationInfo.push({ key: footnoteReference, position: footnoteReferenceLocation });
      }

      startOfFootnoteReferenceSearch = footnoteReferenceLocation - 1;
    } while (footnoteReferenceLocation > 0);

    footnoteKeys.add(footnoteReference.toLowerCase());
  };

  for (const position of positions) {
    const footnote = text.substring(position.start.offset, position.end.offset);
    footnotes.unshift(footnote);

    getAllFootnoteReferences(text, footnote, position.start.offset);
  }

  let footnoteIndex = 1;
  const footnotesAdded = new Set<string>();
  for (const footnote of footnotes) {
    if (footnotesAdded.has(footnote)) {
      continue;
    }

    footnotesAdded.add(footnote);
    const footnoteKey = footnoteToFootnoteKey.get(footnote);
    const newFootnoteKey = `[^${footnoteIndex++}]`;
    oldKeyToNewKey.set(footnoteKey.toLowerCase(), newFootnoteKey);
  }

  footnoteReferenceLocationInfo.sort((pos1: keyInfo, pos2: keyInfo) => {
    return pos2.position - pos1.position;
  });

  // Keep all edits in original coordinates, including definition keys and duplicate removals.
  const replacements: textReplacement[] = [];
  const deletions: textReplacement[] = [];
  for (const footnoteReference of footnoteReferenceLocationInfo) {
    const newFootnoteKey = oldKeyToNewKey.get(footnoteReference.key.toLowerCase());

    replacements.push({ startIndex: footnoteReference.position, endIndex: footnoteReference.position + footnoteReference.key.length, value: newFootnoteKey });
  }

  footnotesAdded.clear();
  for (const position of positions.slice().reverse()) {
    const footnote = text.substring(position.start.offset, position.end.offset);
    if (footnotesAdded.has(footnote)) {
      let start = position.start.offset;
      if (text[start - 1] === '\n' && text[position.end.offset] === '\n') {
        start--;
      }
      deletions.push({ startIndex: start, endIndex: position.end.offset, value: '' });
      continue;
    }

    footnotesAdded.add(footnote);
    const footnoteKey = footnoteToFootnoteKey.get(footnote);
    const newFootnoteKey = oldKeyToNewKey.get(footnoteKey.toLowerCase());
    // A differently worded definition with the same key may already be in the reference edits.
    if (!replacements.some((replacement) => replacement.startIndex === position.start.offset)) {
      replacements.push({ startIndex: position.start.offset, endIndex: position.start.offset + footnoteKey.length, value: newFootnoteKey });
    }
  }

  // Duplicate definitions can contain references scheduled for renumbering. Deleting the whole
  // definition takes precedence: union deletions and discard the edits inside them before applying.
  const deletionRanges = new ProtectedRanges(deletions);
  const nonOverlappingReplacements = replacements.filter((replacement) => {
    return !deletionRanges.isProtected(replacement.startIndex, replacement.endIndex);
  });
  nonOverlappingReplacements.push(...deletionRanges.ranges.map((range) => ({ ...range, value: '' })));
  return replaceTextRanges(text, nonOverlappingReplacements.sort((a, b) => a.startIndex - b.startIndex));
}

/**
 * Makes sure that the style of either strong or emphasis is consistent.
 * @param {string} text The text to style either the strong or emphasis in a consistent manner
 * @param {string} style The style to use for the emphasis indicator (i.e. underscore, asterisk, or consistent)
 * @param {MDAstTypes} type The type of element to make consistent and the value should be either strong or emphasis
 * @param {ProtectedRanges} protectedRanges The regions whose overlapping delimiters must be skipped
 * @return {string} The text with either strong or emphasis styles made consistent
 */
export function makeEmphasisOrBoldConsistent(text: string, style: string, type: MDAstTypes, protectedRanges: ProtectedRanges): string {
  const delimiterLength = type === MDAstTypes.Bold ? 2 : 1;
  // Only delimiters change: enclosing a protected link is allowed, being enclosed by one is not.
  // Filter before choosing the first indicator so protected delimiters cannot determine the style.
  const positions: Position[] = getPositions(type, text).filter((position) => {
    return !protectedRanges.isProtected(position.start.offset, position.start.offset + delimiterLength) &&
      !protectedRanges.isProtected(position.end.offset - delimiterLength, position.end.offset);
  });
  if (positions.length === 0) {
    return text;
  }

  let indicator: string;
  if (style === 'underscore') {
    indicator = '_';
  } else if (style === 'asterisk') {
    indicator = '*';
  } else {
    const firstPosition = positions[positions.length - 1];
    indicator = text.substring(firstPosition.start.offset, firstPosition.start.offset + 1);
  }

  // make the size two for the indicator when the type is strong
  if (type === MDAstTypes.Bold) {
    indicator += indicator;
  }

  // Nested nodes overlap, but their delimiter runs are disjoint. Leave their interiors untouched.
  const replacements: textReplacement[] = [];
  for (const position of positions) {
    replacements.push({ startIndex: position.start.offset, endIndex: position.start.offset + indicator.length, value: indicator });
    replacements.push({ startIndex: position.end.offset - indicator.length, endIndex: position.end.offset, value: indicator });
  }

  return applyNonOverlappingReplacements(text, replacements);
}

/**
   * Makes sure that blockquotes, paragraphs, and list items have two spaces at the end of them if the following line continues its content.
   * @param {string} text The text to make sure that the two spaces are added to if there are consecutive lines of content
   * @param {LineBreakIndicators} indicator The indicator to use for the lines that do not already use a blank line indicator
   * @param {ProtectedRanges} protectedRanges The regions to hide from line-ending decisions
   * @return {string} The text with two spaces at the end of lines of paragraphs, list items, and blockquotes where there were consecutive lines of content.
   */
export function addTwoSpacesAtEndOfLinesFollowedByAnotherLineOfTextContent(text: string, indicator: LineBreakIndicators, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  const maskedSource = maskLeadingHtmlCommentsWithContent(projection.source, protectedRanges);
  const positions = maskedSource === undefined
    ? getProjectedNodeRanges(MDAstTypes.Paragraph, projection)
    : projectPositions(getParagraphPositionsFromText(maskedSource), projection);
  if (positions.length === 0) {
    return text;
  }

  text = projection.text;
  for (const position of positions) {
    const paragraphLines = text.substring(position.startIndex, position.endIndex).split('\n');
    const lastLineIndex = paragraphLines.length - 1;
    // only update paragraph if there is more than 1 line present
    if (lastLineIndex < 1) {
      continue;
    }

    let startIndex = 0;
    // if we are dealing with a blockquote and the first line is a callout indicator, skip the callout
    if (calloutTypeRegex.test(paragraphLines[0]) && paragraphLines[1].startsWith('>')) {
      startIndex = 1;

      if (lastLineIndex < 2) {
        continue;
      }
    }

    for (let i = startIndex; i < lastLineIndex; i++) {
      const paragraphLine = paragraphLines[i];

      if (lineEndsInLineBreak(paragraphLine, indicator)) {
        continue;
      }

      paragraphLines[i] = addOrReplaceLineEnding(paragraphLine, indicator);
    }

    text = replaceTextBetweenStartAndEndWithNewValue(text, position.startIndex, position.endIndex, paragraphLines.join('\n'));
  }

  return applyProjectedChanges(projection, text);
}

function lineEndsInLineBreak(paragraphLine: string, indicator: LineBreakIndicators): boolean {
  if (paragraphLine.endsWith('<br>') && indicator == LineBreakIndicators.LineBreakHtmlNotXml) {
    return true;
  }

  if (paragraphLine.endsWith('<br/>') && indicator == LineBreakIndicators.LineBreakHtml) {
    return true;
  }

  if (paragraphLine.endsWith('  ') && indicator == LineBreakIndicators.TwoSpaces) {
    return true;
  }

  if (!paragraphLine.endsWith('\\\\') && paragraphLine.endsWith('\\') && indicator == LineBreakIndicators.Backslash) {
    return true;
  }

  return false;
}

function addOrReplaceLineEnding(paragraphLine: string, indicator: LineBreakIndicators): string {
  paragraphLine = paragraphLine.trimEnd();
  let numCharsToRemove = 0;
  if (paragraphLine.endsWith('<br>')) {
    numCharsToRemove = 4;
  }

  if (paragraphLine.endsWith('<br/>')) {
    numCharsToRemove = 5;
  }

  if (!paragraphLine.endsWith('\\\\') && paragraphLine.endsWith('\\')) {
    numCharsToRemove = 1;
  }

  if (numCharsToRemove) {
    paragraphLine = paragraphLine.substring(0, paragraphLine.length - numCharsToRemove);
  }

  return paragraphLine.trimEnd() + indicator;
}

/**
 * Makes sure that paragraphs have a single new line before and after them.
 * @param {string} text The text to make sure that paragraphs have only 1 new line before and after them
 * @param {ProtectedRanges} protectedRanges The regions to hide when determining paragraph boundaries
 * @return {string} The text with paragraphs with a single new line before and after them.
 */
export function makeSureThereIsOnlyOneBlankLineBeforeAndAfterParagraphs(text: string, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  text = projection.text;
  const hasTrailingLineBreak = text.endsWith('\n');
  // Regex-protected comments and tables change paragraph boundaries, not just their offsets.
  // Read those boundaries from the projection through the shared parse and position cache.
  const positions: Position[] = getPositions(MDAstTypes.Paragraph, text);
  if (positions.length === 0) {
    return projection.source;
  }

  const replacements: textReplacement[] = [];
  const boundaryReplacements = new Map<string, textReplacement>();
  const addBoundaryReplacement = (startIndex: number, endIndex: number, value: string): void => {
    const key = `${startIndex}:${endIndex}`;
    const existing = boundaryReplacements.get(key);
    if (existing) {
      if (existing.value != value) {
        throw new Error(getTextInLanguage('logs.paragraph-gap-conflict-error'));
      }
      return;
    }

    const replacement = { startIndex, endIndex, value };
    boundaryReplacements.set(key, replacement);
    replacements.push(replacement);
  };

  for (const position of positions) {
    // get index of previous new line character to get actual paragraph contents rather than just a snippet
    let startIndex = position.start.offset;
    if (startIndex > 0) {
      startIndex--;
    }

    while (startIndex >= 0 && text.charAt(startIndex) != '\n') {
      startIndex--;
    }
    startIndex++;

    const paragraphLines = text.substring(startIndex, position.end.offset).split('\n');

    // exclude list items, footnote definitions, and blockquotes
    const firstLine = paragraphLines[0].trimStart();
    if (firstLine.startsWith('>') || firstLine.match(startsWithListMarkerRegex) || firstLine.match(footnoteDefinitionIndicatorAtStartOfLine)) {
      continue;
    }

    let newlineIndex = startIndex;
    for (let i = 0; i < paragraphLines.length - 1; i++) {
      const paragraphLine = paragraphLines[i];
      newlineIndex += paragraphLine.length;

      // make sure that lines that end in \, <br>, <br/>, or two or more spaces are in the same paragraph
      const nextLineIsSameParagraph = paragraphLine.endsWith(LineBreakIndicators.LineBreakHtmlNotXml) || paragraphLine.endsWith(LineBreakIndicators.LineBreakHtml) || paragraphLine.endsWith(LineBreakIndicators.TwoSpaces) || (!paragraphLine.endsWith('\\\\') && paragraphLine.endsWith(LineBreakIndicators.Backslash));
      replacements.push({ startIndex: newlineIndex, endIndex: newlineIndex + 1, value: nextLineIsSameParagraph ? '\n' : '\n\n' });
      newlineIndex++;
    }

    // Adjacent paragraphs claim the same newline run. Deduplicate the gap itself,
    // rather than expanding paragraph replacements into overlapping ranges.
    const lineStartIndex = startIndex;
    while (startIndex > 0 && text.charAt(startIndex - 1) == '\n') {
      startIndex--;
    }
    addBoundaryReplacement(startIndex, lineStartIndex, startIndex == 0 ? '' : '\n\n');

    const textLength = text.length;
    let endIndex = position.end.offset;
    // Preserve the legacy expansion: consume one character (including CR), then LFs.
    if (endIndex < textLength) {
      endIndex++;
    }
    while (endIndex < textLength && text.charAt(endIndex) == '\n') {
      endIndex++;
    }

    let endNewLines = '\n\n';
    if (endIndex == textLength) {
      endNewLines = hasTrailingLineBreak ? '\n' : '';
    }
    addBoundaryReplacement(position.end.offset, endIndex, endNewLines);
  }

  return applyProjectedChanges(projection, applyNonOverlappingReplacements(text, replacements));
}

/**
 * Removes spaces before and after markdown link text
 * @param {string} text The text to make that there are no spaces around the link text of
 * @return {string} The text with spaces around link text removed
 */
export function removeSpacesInLinkText(text: string, protectedRanges: ProtectedRanges): string {
  const positions: Position[] = getPositions(MDAstTypes.Link, text);
  const replacements: textReplacement[] = [];

  for (const position of positions) {
    if (position == null) {
      continue;
    }

    // the whole link is guarded rather than just the whitespace being trimmed, because masking had
    // to leave the link itself alone for there to be a link to trim: a region it replaced is one
    // string, not a link with text inside it
    if (protectedRanges.isProtected(position.start.offset, position.end.offset)) {
      continue;
    }

    const regularLink = text.substring(position.start.offset, position.end.offset);
    // skip links that are not are not in markdown format
    if (!regularLink.match(genericLinkRegex)) {
      continue;
    }

    const endLinkTextPosition = regularLink.indexOf(']');
    const newLink = regularLink.substring(0, 1) + regularLink.substring(1, endLinkTextPosition).trim() + regularLink.substring(endLinkTextPosition);
    replacements.push({ startIndex: position.start.offset, endIndex: position.end.offset, value: newLink });
  }

  return applyNonOverlappingReplacements(text, replacements);
}

export function updateItalicsText(text: string, func: (text: string, offset: number, protectedRanges: ProtectedRanges) => textReplacement[], protectedRanges: ProtectedRanges): textReplacement[] {
  const positions: Position[] = getPositions(MDAstTypes.Italics, text);
  const replacements: textReplacement[] = [];

  for (const position of positions) {
    if (protectedRanges.isProtected(position.start.offset, position.start.offset + 1) || protectedRanges.isProtected(position.end.offset - 1, position.end.offset)) {
      continue;
    }
    replacements.push(...func(text.substring(position.start.offset + 1, position.end.offset - 1), position.start.offset + 1, protectedRanges));
  }

  return replacements;
}

export function updateBoldText(text: string, func: (text: string, offset: number, protectedRanges: ProtectedRanges) => textReplacement[], protectedRanges: ProtectedRanges): textReplacement[] {
  const positions: Position[] = getPositions(MDAstTypes.Bold, text);
  const replacements: textReplacement[] = [];

  for (const position of positions) {
    if (protectedRanges.isProtected(position.start.offset, position.start.offset + 2) || protectedRanges.isProtected(position.end.offset - 2, position.end.offset)) {
      continue;
    }
    replacements.push(...func(text.substring(position.start.offset + 2, position.end.offset - 2), position.start.offset + 2, protectedRanges));
  }

  return replacements;
}

type HtmlContainerSpec =
  | { kind: 'blockquote' }
  | { kind: 'indent', columns: number };

const leadingHtmlCommentStartRegex = /^[ \t]*<!--/;
const listMarkerPrefixRegex = /^(?:[-+*]|\d+[.)])/;

function nextTabStop(column: number): number {
  return column + (4 - (column % 4));
}

function visualColumnAtOffset(text: string, offset: number): number {
  const lineStart = getStartOfLineIndex(text, offset);
  let column = 0;
  for (let i = lineStart; i < offset; i++) {
    column = text[i] === '\t' ? nextTabStop(column) : column + 1;
  }

  return column;
}

function getListItemIndentColumns(source: string, listItem: Parent): number {
  const startOffset = listItem.position.start.offset;
  const firstChild = listItem.children[0];
  if (firstChild?.position && firstChild.position.start.line === listItem.position.start.line) {
    return visualColumnAtOffset(source, firstChild.position.start.offset) - visualColumnAtOffset(source, startOffset);
  }

  const markerMatch = listMarkerPrefixRegex.exec(source.substring(startOffset));
  return (markerMatch ? markerMatch[0].length : 1) + 1;
}

function findLeadingHtmlCommentEnd(text: string, commentOpenIndex: number): number {
  if (text.startsWith('<!-->', commentOpenIndex)) {
    return commentOpenIndex + 5;
  }

  if (text.startsWith('<!--->', commentOpenIndex)) {
    return commentOpenIndex + 6;
  }

  const closeIndex = text.indexOf('-->', commentOpenIndex + 4);
  return closeIndex === -1 ? -1 : closeIndex + 3;
}

function hasVisibleUnprotectedTrailingText(source: string, startOffset: number, endOffset: number, protectedRanges: ProtectedRanges): boolean {
  let unprotected = '';
  let cursor = startOffset;
  for (const range of protectedRanges.overlappingRanges(startOffset, endOffset)) {
    if (range.startIndex > cursor) {
      unprotected += source.substring(cursor, range.startIndex);
    }
    cursor = Math.max(cursor, range.endIndex);
  }
  if (cursor < endOffset) {
    unprotected += source.substring(cursor, endOffset);
  }

  let searchIndex = 0;
  while (searchIndex < unprotected.length) {
    const nextCommentStart = unprotected.indexOf('<!--', searchIndex);
    if (nextCommentStart === -1) {
      return unprotected.substring(searchIndex).trim().length > 0;
    }

    if (unprotected.substring(searchIndex, nextCommentStart).trim().length > 0) {
      return true;
    }

    const nextCommentEnd = findLeadingHtmlCommentEnd(unprotected, nextCommentStart);
    if (nextCommentEnd === -1) {
      return false;
    }

    searchIndex = nextCommentEnd;
  }

  return false;
}

function getContainerPrefixLength(line: string, containers: HtmlContainerSpec[]): number {
  let index = 0;
  let column = 0;
  let residualTabColumns = 0;

  for (const container of containers) {
    if (container.kind === 'blockquote') {
      let spaces = 0;
      while (spaces < 3) {
        if (residualTabColumns > 0) {
          residualTabColumns--;
          spaces++;
        } else if (index < line.length && line[index] === ' ') {
          index++;
          column++;
          spaces++;
        } else {
          break;
        }
      }

      if (residualTabColumns > 0 || index >= line.length || line[index] !== '>') {
        break;
      }

      index++;
      column++;
      if (index < line.length && line[index] === ' ') {
        index++;
        column++;
      } else if (index < line.length && line[index] === '\t') {
        const tabWidth = nextTabStop(column) - column;
        index++;
        column += tabWidth;
        residualTabColumns = tabWidth - 1;
      }
    } else {
      let needed = container.columns;
      while (needed > 0) {
        if (residualTabColumns > 0) {
          const used = Math.min(needed, residualTabColumns);
          residualTabColumns -= used;
          needed -= used;
        } else if (index < line.length && line[index] === ' ') {
          index++;
          column++;
          needed--;
        } else if (index < line.length && line[index] === '\t') {
          const tabWidth = nextTabStop(column) - column;
          index++;
          column += tabWidth;
          if (tabWidth > needed) {
            residualTabColumns = tabWidth - needed;
            needed = 0;
          } else {
            needed -= tabWidth;
          }
        } else {
          break;
        }
      }
    }
  }

  return index;
}

function maskHtmlCommentPreservingLength(commentText: string, containers: HtmlContainerSpec[]): string {
  if (!commentText.includes('\n')) {
    return 'a'.repeat(commentText.length);
  }

  const lines = commentText.split('\n');
  const lastLineIndex = lines.length - 1;

  // Line 0 always begins at `<!--` (non-CR length >= 4). Replace it with an underscore thematic
  // break so preceding paragraphs neither merge nor become Setext headings, and enclosing list
  // items remain non-empty across multiple blank middle lines.
  const firstLineHasCr = lines[0].endsWith('\r');
  const firstLineBodyLength = lines[0].length - (firstLineHasCr ? 1 : 0);
  lines[0] = '___' + ' '.repeat(firstLineBodyLength - 3) + (firstLineHasCr ? '\r' : '');

  for (let i = 1; i < lastLineIndex; i++) {
    const line = lines[i];
    const hasCr = line.endsWith('\r');
    const body = hasCr ? line.slice(0, -1) : line;
    const prefixLength = getContainerPrefixLength(body, containers);
    lines[i] = body.substring(0, prefixLength) + ' '.repeat(body.length - prefixLength) + (hasCr ? '\r' : '');
  }

  const closingLine = lines[lastLineIndex];
  const closingHasCr = closingLine.endsWith('\r');
  const closingBody = closingHasCr ? closingLine.slice(0, -1) : closingLine;
  const closingPrefixLength = getContainerPrefixLength(closingBody, containers);
  lines[lastLineIndex] = closingBody.substring(0, closingPrefixLength) + 'a'.repeat(closingBody.length - closingPrefixLength) + (closingHasCr ? '\r' : '');

  return lines.join('\n');
}

/**
 * CommonMark parses a line starting with `<!--` as a Type 2 HTML block even when `-->` closes on
 * the same line and paragraph text follows. Replace those leading comments with same-length text
 * so paragraph boundaries include lines that begin with an HTML comment followed by content.
 */
function maskLeadingHtmlCommentsWithContent(source: string, protectedRanges: ProtectedRanges): string | undefined {
  if (getPositions(MDAstTypes.Html, source).length === 0) {
    return undefined;
  }

  const ast = parseTextToAST(source);
  const replacements: textReplacement[] = [];
  const walk = (node: Nodes, containers: HtmlContainerSpec[]): void => {
    if (!('children' in node)) {
      return;
    }

    let nextContainers = containers;
    if (node.type === (MDAstTypes.Blockquote as string)) {
      nextContainers = [...containers, { kind: 'blockquote' }];
    } else if (node.type === (MDAstTypes.ListItem as string) && node.position) {
      nextContainers = [...containers, { kind: 'indent', columns: getListItemIndentColumns(source, node) }];
    } else if (node.type === (MDAstTypes.Footnote as string)) {
      nextContainers = [...containers, { kind: 'indent', columns: 4 }];
    }

    const isBlockContainer =
      node.type === 'root' ||
      node.type === (MDAstTypes.Blockquote as string) ||
      node.type === (MDAstTypes.ListItem as string) ||
      node.type === (MDAstTypes.Footnote as string);

    for (const child of node.children) {
      if (isBlockContainer && child.type === (MDAstTypes.Html as string) && child.position) {
        const startOffset = child.position.start.offset;
        const endOffset = child.position.end.offset;
        const htmlText = source.substring(startOffset, endOffset);
        const openMatch = leadingHtmlCommentStartRegex.exec(htmlText);
        if (openMatch) {
          const commentOpenIndex = openMatch[0].length - 4;
          const commentEndIndex = findLeadingHtmlCommentEnd(htmlText, commentOpenIndex);
          if (commentEndIndex !== -1) {
            const maskStart = startOffset + commentOpenIndex;
            const maskEnd = startOffset + commentEndIndex;
            if (!protectedRanges.isProtected(maskStart, maskEnd) &&
                hasVisibleUnprotectedTrailingText(source, maskEnd, endOffset, protectedRanges)) {
              const commentText = htmlText.substring(commentOpenIndex, commentEndIndex);
              replacements.push({
                startIndex: maskStart,
                endIndex: maskEnd,
                value: maskHtmlCommentPreservingLength(commentText, nextContainers),
              });
            }
          }
        }
      }

      walk(child, nextContainers);
    }
  };

  walk(ast, []);
  if (replacements.length === 0) {
    return undefined;
  }

  return replaceTextRanges(source, replacements);
}

function getParagraphPositionsFromText(text: string): Position[] {
  const ast = parseMarkdownToAST(text);
  const positions: Position[] = [];
  visit(ast, (node: Nodes, index: number, parent: Parent) => {
    if (node.type !== (MDAstTypes.Paragraph as string)) {
      return;
    }

    const position = node.position ?? reconstructNodePosition(node, parent, index, text);
    if (position) {
      positions.push(position);
    }
  });
  positions.sort((a, b) => b.start.offset - a.start.offset);
  return positions;
}

function projectPositions(positions: Position[], projection: DocumentProjection): TextRange[] {
  const ranges: TextRange[] = [];
  for (const position of positions) {
    const startIndex = projection.sourceToProjection(position.start.offset);
    const endIndex = projection.sourceToProjection(position.end.offset);
    // A node starting inside a token is skipped whole, losing edits to its visible part if it
    // extends past the token. paragraph-blank-lines instead parses the projection itself.
    if (startIndex !== undefined && endIndex !== undefined && !projection.isToken(startIndex)) {
      ranges.push({ startIndex, endIndex });
    }
  }

  return ranges;
}

function getProjectedNodeRanges(type: MDAstTypes, projection: DocumentProjection): TextRange[] {
  return projectPositions(getPositions(type, projection.source), projection);
}

function applyProjectedChanges(projection: DocumentProjection, projectedText: string): string {
  const replacements: textReplacement[] = [];
  for (const edit of getEditsBetween(projection.text, projectedText)) {
    const range = projection.editRangeToSource(edit);
    if (range) {
      replacements.push({ ...range, value: edit.value });
    }
  }

  return applyNonOverlappingReplacements(projection.source, replacements);
}

function getProjectedInlineMathRangesAfterBlockChanges(projection: DocumentProjection, projectedText: string): TextRange[] {
  // The old second pass reparsed after updating block math. Use the original inline nodes and
  // shift their boundaries past the first pass's edits instead; the decision view is never parsed.
  const edits = getEditsBetween(projection.text, projectedText);
  const shiftOffset = (offset: number): number | undefined => {
    let shift = 0;
    for (const edit of edits) {
      if (edit.startIndex > offset) {
        break;
      }
      if (edit.endIndex > offset) {
        return undefined;
      }
      shift += edit.value.length - (edit.endIndex - edit.startIndex);
    }

    return offset + shift;
  };

  const ranges: TextRange[] = [];
  for (const range of getProjectedNodeRanges(MDAstTypes.InlineMath, projection)) {
    const startIndex = shiftOffset(range.startIndex);
    const endIndex = shiftOffset(range.endIndex);
    if (startIndex !== undefined && endIndex !== undefined) {
      ranges.push({ startIndex, endIndex });
    }
  }

  return ranges;
}

export function ensureEmptyLinesAroundFencedCodeBlocks(text: string, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  let projectedText = projection.text;
  const positions = getProjectedNodeRanges(MDAstTypes.Code, projection);

  for (const position of positions) {
    const codeBlock = projectedText.substring(position.startIndex, position.endIndex);
    if (!codeBlock.startsWith('```') && !codeBlock.startsWith(`~~~`)) {
      continue;
    }

    projectedText = makeSureContentHasEmptyLinesAddedBeforeAndAfter(projectedText, position.startIndex, position.endIndex);
  }

  return applyProjectedChanges(projection, projectedText);
}

export function ensureEmptyLinesAroundMathBlock(text: string, numberOfDollarSignsForMathBlock: number, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  let projectedText = projection.text;
  let positions = getProjectedNodeRanges(MDAstTypes.Math, projection);
  for (const position of positions) {
    projectedText = makeSureContentHasEmptyLinesAddedBeforeAndAfter(projectedText, position.startIndex, position.endIndex);
  }

  positions = getProjectedInlineMathRangesAfterBlockChanges(projection, projectedText);
  for (const position of positions) {
    if (!projectedText.substring(position.startIndex, position.endIndex).startsWith('$'.repeat(numberOfDollarSignsForMathBlock))) {
      continue;
    }

    projectedText = makeSureContentHasEmptyLinesAddedBeforeAndAfter(projectedText, position.startIndex, position.endIndex);
  }

  return applyProjectedChanges(projection, projectedText);
}

export function ensureEmptyLinesAroundBlockquotes(text: string, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  let projectedText = projection.text;
  const positions = getProjectedNodeRanges(MDAstTypes.Blockquote, projection);
  for (const position of positions) {
    // make sure to shift end to the next new line character just in case blockquotes are nested which can cause changes to move content out of the original position expected
    let endIndex = position.endIndex;
    while (endIndex < projectedText.length - 1 && projectedText.charAt(endIndex) !== '\n') {
      endIndex++;
    }

    projectedText = makeSureContentHasEmptyLinesAddedBeforeAndAfter(projectedText, position.startIndex, endIndex, true);
  }

  return applyProjectedChanges(projection, projectedText);
}

export function ensureEmptyLinesAroundHorizontalRule(text: string, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  let projectedText = projection.text;
  const positions = getProjectedNodeRanges(MDAstTypes.HorizontalRule, projection);
  for (const position of positions) {
    projectedText = makeSureContentHasEmptyLinesAddedBeforeAndAfter(projectedText, position.startIndex, position.endIndex);
  }
  return applyProjectedChanges(projection, projectedText);
}

export function updateOrderedListItemIndicators(text: string, orderedListStyle: OrderListItemStyles, orderedListEndStyle: OrderListItemEndOfIndicatorStyles, preserveStart: boolean, protectedRanges: ProtectedRanges): string {
  // Keep the real tree's list boundaries; ignored blocks do not join otherwise separate lists.
  const positions: Position[] = getPositions(MDAstTypes.List, text);
  if (!positions) {
    return text;
  }

  const listItemRegex = /^(( |\t|> )*)((\d+(\.|\)))|[-*+])([^\n]*)$/gm;
  const protectedIndicatorLines = new Set<number>();
  let sourceLine = 0;
  let previousMatchOffset = 0;
  // Nested lists are rewritten before their parents and can change indicator widths. Record
  // eligibility against the original text by line, since renumbering never changes newlines.
  for (const match of text.matchAll(listItemRegex)) {
    sourceLine += countInstances(text.substring(previousMatchOffset, match.index), '\n');
    previousMatchOffset = match.index;
    const indicatorStart = match.index + match[1].length;
    if (protectedRanges.isProtected(indicatorStart, indicatorStart + match[3].length)) {
      protectedIndicatorLines.add(sourceLine);
    }
  }

  for (const position of positions) {
    let start = position.start.offset;
    while (start > 0 && text.charAt(start - 1) !== '\n') {
      start--;
    }
    let listText = text.substring(start, position.end.offset);

    const getListItemLevel = function (preListItemIndicatorContent: string): number {
      const lastBlockQuoteIndicator = preListItemIndicatorContent.lastIndexOf('> ');
      if (lastBlockQuoteIndicator !== -1) {
        preListItemIndicatorContent = preListItemIndicatorContent.substring(lastBlockQuoteIndicator + 2);
      }

      preListItemIndicatorContent = preListItemIndicatorContent.replaceAll('\t', '  ');

      return Math.floor((preListItemIndicatorContent.split(' ').length - 1) / 2) + 1;
    };

    const preListIndicatorLevelsToIndicatorNumber = new Map<number, number>();
    const removeListItemsItemIndicatorInfo = function (start: number, end: number) {
      let i = end;
      while (i > start) {
        preListIndicatorLevelsToIndicatorNumber.delete(i--);
      }
    };

    let lastItemListIndicatorLevel = -1;
    let currentLine = countInstances(text.substring(0, start), '\n');
    let previousListMatchOffset = 0;
    listText = listText.replace(listItemRegex, (listItem: string, $1: string = '', _$2: string, $3: string, _$4: string, _$5: string, $6: string, offset: number) => {
      currentLine += countInstances(listText.substring(previousListMatchOffset, offset), '\n');
      previousListMatchOffset = offset;
      // Masked indicators neither changed nor participated in level/counter tracking.
      if (protectedIndicatorLines.has(currentLine)) {
        return listItem;
      }

      // _$4 is the indicator with its terminator attached (`1.` or `1)`), so it has to be
      // parsed rather than coerced: Number('1.') is 1, but Number('1)') is NaN.
      let listItemIndicatorNumber = (orderedListStyle === OrderListItemStyles.Preserve || preserveStart) ? parseInt(_$4, 10) : 1;
      const listItemIndicatorLevel = getListItemLevel($1);
      // when dealing with a value that is not an int reset all values greater than or equal to the current list level
      if (!/^\d/.test($3)) {
        const highestCurrentValue = listItemIndicatorLevel > lastItemListIndicatorLevel ? listItemIndicatorLevel : lastItemListIndicatorLevel;
        removeListItemsItemIndicatorInfo(listItemIndicatorLevel, highestCurrentValue);

        return listItem; // skip to the next item if the current item is not an ordered list item
      }

      if (preListIndicatorLevelsToIndicatorNumber.has(listItemIndicatorLevel)) {
        if (orderedListStyle === OrderListItemStyles.Ascending) {
          listItemIndicatorNumber = preListIndicatorLevelsToIndicatorNumber.get(listItemIndicatorLevel) + 1;
          preListIndicatorLevelsToIndicatorNumber.set(listItemIndicatorLevel, listItemIndicatorNumber);
        } else if (preserveStart) {
          listItemIndicatorNumber = preListIndicatorLevelsToIndicatorNumber.get(listItemIndicatorLevel);
        }
      } else {
        preListIndicatorLevelsToIndicatorNumber.set(listItemIndicatorLevel, listItemIndicatorNumber);
      }

      // if we have removed an indentation level then go ahead and remove the last set of sublist info for any levels between those two levels
      if (lastItemListIndicatorLevel > listItemIndicatorLevel) {
        removeListItemsItemIndicatorInfo(listItemIndicatorLevel, lastItemListIndicatorLevel);
      }

      lastItemListIndicatorLevel = listItemIndicatorLevel;

      return `${$1}${listItemIndicatorNumber}${orderedListEndStyle}${$6}`;
    });

    text = replaceTextBetweenStartAndEndWithNewValue(text, start, position.end.offset, listText);
  }

  return text;
}

export function updateUnorderedListItemIndicators(text: string, unorderedListStyle: UnorderedListItemStyles, protectedRanges: ProtectedRanges): string {
  // Only the bullet changes; protected content inside an otherwise editable item is irrelevant.
  // Filter before consistent-style selection so ignored bullets cannot choose the style.
  const positions: Position[] = getPositions(MDAstTypes.ListItem, text).filter((position) => !protectedRanges.isProtected(position.start.offset, position.start.offset + 1));
  if (!positions) {
    return text;
  }

  const orderedListAndCheckboxIndicatorRegex = /^((\d+[.)])|(- \[[ x]\]))/m;

  let unorderedStyle: string = unorderedListStyle;
  if (unorderedListStyle == UnorderedListItemStyles.Consistent) {
    let i = positions.length - 1;
    while (i >= 0) {
      const listText = text.substring(positions[i].start.offset, positions[i].end.offset);
      i--;
      if (listText.match(orderedListAndCheckboxIndicatorRegex)) {
        continue;
      }

      unorderedStyle = listText.charAt(0);
      break;
    }

    if (i == -1) {
      return text;
    }
  }

  const replacements: textReplacement[] = [];
  for (const position of positions) {
    const listText = text.substring(position.start.offset, position.end.offset);

    if (listText.match(orderedListAndCheckboxIndicatorRegex)) {
      continue;
    }

    // List item spans nest, but their bullets do not. Replacing only the bullet preserves inner
    // edits; nested bullets are not at the start of a line and cannot change the regex above.
    replacements.push({ startIndex: position.start.offset, endIndex: position.start.offset + 1, value: unorderedStyle });
  }

  return applyNonOverlappingReplacements(text, replacements);
}

/**
* Updates all blockquotes in the provided text based on the function provided.
* @param {string} text - The text to update the blockquotes in.
* @param {function} prepareUpdate - Prepares each blockquote's line decisions before any text is rewritten.
* @return {string} The text with the blockquotes updated based on the provided function.
*/
export function updateBlockquotes(text: string, prepareUpdate: (text: string, offset: number) => (text: string) => string): string {
  const positions: Position[] = getPositions(MDAstTypes.Blockquote, text);
  const updates = new Map<Position, (text: string) => string>();
  for (const position of positions) {
    let endIndex = position.end.offset;
    while (endIndex < text.length - 1 && text.charAt(endIndex) !== '\n') {
      endIndex++;
    }
    updates.set(position, prepareUpdate(text.substring(position.start.offset, endIndex), position.start.offset));
  }

  // Keep the descending, per-level rewrites: nested blockquotes must see the inner level's result.
  // Only marker spacing changes, so prepared decisions follow line order rather than stale offsets.
  for (const position of positions) {
    const func = updates.get(position);
    // make sure to shift end to the next new line character just in case blockquotes are nested which can cause changes to move content out of the original position expected
    let endIndex = position.end.offset;
    while (endIndex < text.length - 1 && text.charAt(endIndex) !== '\n') {
      endIndex++;
    }

    let blockquoteContents = text.substring(position.start.offset, endIndex);
    blockquoteContents = func(blockquoteContents);

    text = replaceTextBetweenStartAndEndWithNewValue(text, position.start.offset, endIndex, blockquoteContents);
  }

  return text;
}


export function makeSureMathBlockIndicatorsAreOnTheirOwnLines(text: string, numberOfDollarSignsForMathBlock: number, protectedRanges: ProtectedRanges): string {
  const projection = protectedRanges.projection();
  let projectedText = projection.text;
  let positions = getProjectedNodeRanges(MDAstTypes.Math, projection);
  const mathOpeningIndicatorRegex = new RegExp('^(\\${' + numberOfDollarSignsForMathBlock + ',})(\\n*)');
  const mathEndingIndicatorRegex = new RegExp('(\\n*)(\\${' + numberOfDollarSignsForMathBlock + ',})([^\\$]*)$');
  for (const position of positions) {
    const mathBlock = projectedText.substring(position.startIndex, position.endIndex);
    const mathBlockIndexes = breakMathBlockIntoMultipleBlocksIfNeedBe(mathBlock, numberOfDollarSignsForMathBlock, position.startIndex);

    // These ranges can overlap (notably with three indicators). Preserve the sequential rewrites
    // on the decision view; collecting independent replacements here duplicates math delimiters.
    for (const blockIndexes of mathBlockIndexes) {
      projectedText = addBlankLinesAroundStartAndStopMathIndicators(projectedText, blockIndexes.startIndex, blockIndexes.endIndex, mathOpeningIndicatorRegex, mathEndingIndicatorRegex);
    }
  }

  positions = getProjectedInlineMathRangesAfterBlockChanges(projection, projectedText);
  for (const position of positions) {
    if (!projectedText.substring(position.startIndex, position.endIndex).startsWith('$'.repeat(numberOfDollarSignsForMathBlock))) {
      continue;
    }

    projectedText = addBlankLinesAroundStartAndStopMathIndicators(projectedText, position.startIndex, position.endIndex, mathOpeningIndicatorRegex, mathEndingIndicatorRegex);
  }

  return applyProjectedChanges(projection, projectedText);
}

function breakMathBlockIntoMultipleBlocksIfNeedBe(mathBlock: string, numberOfDollarSignsForMathBlock: number, startIndexOfMathBlock: number): { startIndex: number, endIndex: number }[] {
  let mathBlockIndicator = '$'.repeat(numberOfDollarSignsForMathBlock);
  let endOfOpeningIndicator = numberOfDollarSignsForMathBlock;
  while (mathBlock.charAt(endOfOpeningIndicator) === '$') {
    mathBlockIndicator += '$';
    endOfOpeningIndicator++;
  }

  const mathBlockIndexes = [] as { startIndex: number, endIndex: number }[];

  let matchCount = countInstances(mathBlock, mathBlockIndicator);
  if (matchCount <= 1) {
    return [];
  } else if (matchCount === 2) {
    mathBlockIndexes.unshift({
      startIndex: startIndexOfMathBlock,
      endIndex: startIndexOfMathBlock + mathBlock.length,
    });

    return mathBlockIndexes;
  } else if (matchCount === 3) {
    mathBlockIndexes.unshift({
      startIndex: startIndexOfMathBlock,
      endIndex: startIndexOfMathBlock + mathBlock.indexOf(mathBlockIndicator, mathBlockIndicator.length) + mathBlockIndicator.length,
    });
  }

  // if there is an odd amount of matches, remove one from the list so it is even
  if (matchCount % 2 === 1) {
    matchCount--;
  }

  // pair the earliest matches together until there are no more pairs
  let startIndex = startIndexOfMathBlock;
  let startSearch = mathBlockIndicator.length;
  while (matchCount > 2) {
    const endOfIndex = mathBlock.indexOf(mathBlockIndicator, startSearch) + mathBlockIndicator.length;
    mathBlockIndexes.unshift({
      startIndex: startIndex,
      endIndex: startIndexOfMathBlock + endOfIndex,
    });

    startIndex = startIndexOfMathBlock + endOfIndex + 1;
    startSearch = endOfIndex + 1;
    matchCount -= 2;
  }

  mathBlockIndexes.unshift({
    startIndex: startIndexOfMathBlock + mathBlock.indexOf(mathBlockIndicator, startSearch),
    endIndex: startIndexOfMathBlock + mathBlock.length,
  });

  return mathBlockIndexes;
}

function addBlankLinesAroundStartAndStopMathIndicators(text: string, mathBlockStartIndex: number, mathBlockEndIndex: number, mathOpeningIndicatorRegex: RegExp, mathEndingIndicatorRegex: RegExp): string {
  const startOfLine = text.substring(getStartOfLineIndex(text, mathBlockStartIndex), mathBlockStartIndex) ?? '';
  const [lineStart] = getStartOfLineWhitespaceOrBlockquoteLevel(startOfLine, startOfLine.length);
  const startOfEndingLine = text.substring(getStartOfLineIndex(text, mathBlockEndIndex), mathBlockEndIndex) ?? '';
  let mathBlock = text.substring(mathBlockStartIndex, mathBlockEndIndex);
  const isBlockquote = startsWithBlockquote.test(startOfLine.trim());
  let startingNewLineAdded = false;

  mathBlock = mathBlock.replace(mathOpeningIndicatorRegex, (_: string, $1: string, $2: string = '') => {
    let newOpening = '';
    if (!isBlockquote && startOfLine.trim() != '') {
      newOpening += '\n';
      startingNewLineAdded = true;
    } else if (isBlockquote && !emptyLineMathBlockquoteRegex.test(startOfLine)) {
      newOpening += '\n' + lineStart;
      startingNewLineAdded = true;
    }

    newOpening += $1 + '\n';

    // a new line is being added
    if ($2 === '' && isBlockquote) {
      newOpening += lineStart;
    }

    return newOpening;
  });
  mathBlock = mathBlock.replace(mathEndingIndicatorRegex, (match: string, $1: string = '', $2: string, $3: string) => {
    const groupOneIsEmpty = $1 === '';

    // make sure that a blank blockquote line is checked for in order to determine if a change needs to happen just for blockquotes
    if (groupOneIsEmpty && isBlockquote && emptyLineMathBlockquoteRegex.test(startOfEndingLine.trim())) {
      return match;
    } else if (groupOneIsEmpty && isBlockquote) { // a new line is being added
      return '\n' + lineStart + $2 + $3;
    }

    return '\n' + $2 + $3;
  });

  // try to cleanup whitespace that may get left behind by this logic when moving the opening
  // math block indicators to its own line
  // eslint-disable-next-line no-unmodified-loop-condition -- the logic here does break, so there is no need to be stringent about no loop condition changing
  while (startingNewLineAdded && mathBlockStartIndex > 0) {
    const previousChar = text[mathBlockStartIndex - 1];
    if (previousChar !== ' ' && previousChar !== '\t') {
      break;
    }

    mathBlockStartIndex--;
  }

  return replaceTextBetweenStartAndEndWithNewValue(text, mathBlockStartIndex, mathBlockEndIndex, mathBlock);
}

/**
 * Gets a list of all tables in the provided text and returns a list of starting and ending positions from the
 * last to first found based on index.
 * @param {string} text - The text to get the list of table locations from.
 * @return {{startIndex: number, endIndex: number}[]} An array of start and end indexes of each table found from last to earliest.
 */
export function getAllTablesInText(text: string): { startIndex: number, endIndex: number }[] {
  const regexMatches = [...text.matchAll(tableSeparator)];
  const positions: { startIndex: number, endIndex: number }[] = [];
  for (const match of regexMatches) {
    const startOfCurrentLine = getStartOfLineIndex(text, match.index);
    if (startOfCurrentLine === 0) {
      continue;
    }

    const startOfPreviousLine = getStartOfLineIndex(text, startOfCurrentLine - 1);

    const separatorRowMatch = match[0];
    const tableRowSeparator = text.substring(startOfCurrentLine, match.index + separatorRowMatch.length);
    if (isInvalidTableSeparatorRow(tableRowSeparator, separatorRowMatch)) {
      continue;
    }

    let start = startOfPreviousLine;
    let firstLine = text.substring(startOfPreviousLine, startOfCurrentLine - 1);
    // a table must have a pipe in either the header or the separator row
    if (!separatorRowMatch.includes('|') && !firstLine.includes('|')) {
      continue;
    }

    firstLine = firstLine.replace(tableStartingPipe, (match: string) => {
      start += match.length - 1;

      return '';
    });
    let delimiterLine = separatorRowMatch.replace(tableStartingPipe, '');
    if (firstLine.endsWith('|')) {
      firstLine = firstLine.slice(0, -1);
    }

    if (delimiterLine.endsWith('|')) {
      delimiterLine = delimiterLine.slice(0, -1);
    }

    // if the delimiter row and the first row do not have the same amount of cells,
    // we are not dealing with a table
    if (countTableDelimiters(firstLine) !== countTableDelimiters(delimiterLine)) {
      continue;
    }

    // need to check that two lines before the separator line does not start and end with a pipe
    if (startOfPreviousLine !== 0) {
      const startOfTwoLinesPrior = getStartOfLineIndex(text, startOfPreviousLine - 1);
      const twoLinesPrior = text.substring(startOfTwoLinesPrior, startOfPreviousLine - 1);
      if (twoLinesPrior.startsWith('|') || twoLinesPrior.endsWith('|')) {
        // the match is at best a row in a table
        continue;
      }
    }


    let end = match.index + match[0].length;

    if (end >= text.length - 1) {
      positions.push({
        startIndex: start,
        endIndex: text.length,
      });

      continue;
    }

    const remainingLines = text.substring(end + 1).split('\n');
    let index = 0;
    // grab rows as part of the table until empty line or it no longer matches row content
    while (index < remainingLines.length && tableRow.test(remainingLines[index])) {
      end += remainingLines[index].length + 1;
      index++;
    }

    positions.push({
      startIndex: start,
      endIndex: end,
    });
  }

  return positions.reverse();
}

function isInvalidTableSeparatorRow(fullRow: string, separatorMatch: string): boolean {
  if (fullRow.trim() === '') {
    return true;
  }

  // The regex for the separator allows for two back to back pipes in the middle of the row, so we need to filter those results out
  // since they are not valid
  if (separatorMatch.includes('||')) {
    return true;
  }

  // handle a scenario where the regex fails to work as intended and matches the ending of an invalid table separator
  // it could contain text or an invalid table cell for the separator
  const nonSeparatorContent = fullRow.replace(separatorMatch, '');
  return /[^\s>]/.test(nonSeparatorContent);
}

function countTableDelimiters(line: string): number {
  let previousCharIsEscapeChar = false;
  let numEscapeCharsInARow = 0;
  let numDelimiters = 0;
  let currentChar: string;
  for (let i = 0; i < line.length; i++) {
    currentChar = line[i];
    if (currentChar === '\\') {
      numEscapeCharsInARow++;
      previousCharIsEscapeChar = numEscapeCharsInARow % 2 == 1;
    } else {
      numEscapeCharsInARow = 0;
      if (currentChar === '|' && !previousCharIsEscapeChar) {
        numDelimiters++;
      }

      previousCharIsEscapeChar = false;
    }
  }

  return numDelimiters;
}

export function getAllCustomIgnoreSectionsInText(text: string): { startIndex: number, endIndex: number }[] {
  let iteratorIndex = 0;

  const positions: { startIndex: number, endIndex: number }[] = [];
  const startMatches = [...text.matchAll(customIgnoreAllStartIndicator)];
  if (!startMatches || startMatches.length === 0) {
    return positions;
  }

  const endMatches = [...text.matchAll(customIgnoreAllEndIndicator)];

  startMatches.forEach((startMatch) => {
    iteratorIndex = startMatch.index;

    let foundEndingIndicator = false;
    let endingPosition = text.length - 1;
    // eslint-disable-next-line no-unmodified-loop-condition -- endMatches does not need to be modified with regards to being undefined or null
    while (endMatches && endMatches.length !== 0 && !foundEndingIndicator) {
      if (endMatches[0].index <= iteratorIndex) {
        endMatches.shift();
      } else {
        foundEndingIndicator = true;

        const endingIndicator = endMatches[0];
        endingPosition = endingIndicator.index + endingIndicator[0].length;
      }
    }

    positions.push({
      startIndex: iteratorIndex,
      endIndex: endingPosition,
    });

    if (!endMatches || endMatches.length === 0) {
      return;
    }
  });

  return positions.reverse();
}

export function ensureFencedCodeBlocksHasLanguage(text: string, defaultLanguage: string, protectedRanges: ProtectedRanges): string {
  const positions: Position[] = getPositions(MDAstTypes.Code, text);

  for (const position of positions) {
    const codeBlock = text.substring(position.start.offset, position.end.offset);
    if (!codeBlock.startsWith('```')) {
      continue;
    }

    const language = codeBlock.substring(3, codeBlock.indexOf('\n')).trim();
    if (language !== '') {
      continue;
    }

    // nothing is replaced, the language is put in after the fence, so the only place that has to
    // be writable is the point it goes in at
    const insertionPoint = position.start.offset + 3;
    if (protectedRanges.isProtected(insertionPoint, insertionPoint)) {
      continue;
    }

    text = replaceTextBetweenStartAndEndWithNewValue(text, insertionPoint, insertionPoint, defaultLanguage);
  }

  return text;
}

export function getUrlPositions(text: string): Position[] {
  const allLinks = getPositions(MDAstTypes.Link, text);

  const urls: Position[] = [];
  for (let position of allLinks) {
    if (text.substring(position.start.offset, position.end.offset).match(genericLinkRegex)) {
      continue;
    }

    // mailto: seems to get left off when dealing with links even though the url text includes it. So to properly escape it we need to walk back the start of the position
    // mailto: is also special in that it is a URI, but gfm gives it first class citizenship in its autolink setup
    position = includeMailtoPrefix(text, position);

    // we can hit false positives, so check whether or not we come after a URI
    if (isPrecededByUri(text, position)) {
      continue;
    }

    // there seems to be an incongruency between what the markdown parser counts as a link and what the Linter has which is Chinese characters
    // if a link has Chinese characters then we need to cut it short at that point and update the url info accordingly
    urls.push(trimTrailingHanCharacters(text, position));
  }

  urls.push(...getDefinitionUrlPositions(text))
  urls.sort((a, b) => b.start.offset - a.start.offset);

  return urls;
}

function trimTrailingHanCharacters(text: string, position: Position): Position {
  let end = position.end.offset;

  while (end > position.start.offset) {
    const char = text[end - 1];

    if (!hanCharacterOrCommonChinesePunctuationRegex.test(char)) {
      break;
    }

    end--;
  }

  if (end === position.end.offset) {
    return position;
  }

  return {
    ...position,
    end: {
      ...position.end,
      offset: end,
    },
  };
}

function includeMailtoPrefix(text: string, position: Position): Position {
  const prefix = 'mailto:';
  const start = position.start.offset;

  if (start < prefix.length || text.substring(start - prefix.length, start) !== prefix) {
    return position;
  }

  const newStartOffset = start - prefix.length;

  return {
    start: {
      ...position.start,
      offset: newStartOffset,
      column: position.start.column - prefix.length,
    },
    end: position.end,
  };
}

// this function may not be entirely accurate, but it is my best approximation of what this looks like at this time. We can refine this as needed.
function isPrecededByUri(text: string, position: Position): boolean {
  for (let index = position.start.offset - 1; index >= 0; index--) {
    const character = text[index];

    if (character === undefined || character.charCodeAt(0) > 127 || /\s/.test(character)) {
      return false;
    }

    if (character === ':' && index > 0) {
      const previousCharacter = text[index - 1];

      return previousCharacter !== ':';
    }
  }

  return false;
}

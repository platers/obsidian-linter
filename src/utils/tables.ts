// based on https://github.com/alanwsmith/markdown_table_formatter

import { getEAW } from 'meaw';
import { countInstances } from './strings';
import { getTextInLanguage } from '../lang/helpers';

function computeWidth(str: string) {
  let width = 0;
  const normalized = str.normalize('NFC');

  for (const char of normalized) {
    switch (getEAW(char)) {
      case 'F':
      case 'W':
        width += 2;
        break;
      case 'A':
        // ambiguous characters in the Latin-1/Latin Extended range (letters like ü, ß, é and symbols like °, ±) render as a single column
        width += (char.codePointAt(0) ?? 0) <= 0x024F ? 1 : 2;
        break;
      default:
        width += 1;
    }
  }
  return width;
}

interface TableCell {
  text: string;
  width: number;
}

export class MarkdownTableFormatter {
  private cells: TableCell[][];
  private columnWidths: number[];
  private outputTable: string;
  private startOfLine: string;
  // whether each separator cell starts and/or ends with an alignment colon (e.g. :--- , :---: , ---:)
  private separatorColons: {left: boolean, right: boolean}[];
  static formatTable: string;


  constructor() {
    this.cells = [];
    this.columnWidths = [];
    this.outputTable = '';
    this.startOfLine = '';
    this.separatorColons = [];
  }

  private getColumnWidths() {
    this.columnWidths = [];
    for (let row_i = 0, row_l = this.cells.length; row_i < row_l; row_i++) {
      for (let col_i = 0, col_l = this.cells[row_i].length; col_i < col_l; col_i++) {
        const strLen = this.cells[row_i][col_i].width;
        if (this.columnWidths[col_i] === undefined || this.columnWidths[col_i] < strLen) {
          this.columnWidths[col_i] = strLen;
        }
      }
    }
  }

  private importTable(table: string, getSourceCell: (cell: string, offset: number) => string) {
    const tableRows = table.split('\n');

    let rowOffset = 0;

    // Remove leading empty lines
    while (tableRows[0].indexOf('|') === -1) {
      rowOffset += tableRows[0].length + 1;
      tableRows.shift();
    }

    for (let row_i = 0, row_l = tableRows.length; row_i < row_l; row_i++) {
      let cellOffset = rowOffset;
      rowOffset += tableRows[row_i].length + 1;
      if (tableRows[row_i].indexOf('|') === -1) {
        continue;
      }

      // cleanup lines to help make sure things actual end up looking right in blockquote info
      const rowLength = tableRows[row_i].length;
      tableRows[row_i] = this.trimStartOfLineContent(tableRows[row_i]);
      cellOffset += rowLength - tableRows[row_i].length;

      this.cells[row_i] = [];

      const rowColumns = tableRows[row_i].split('|');

      for (let col_i = 0, col_l = rowColumns.length; col_i < col_l; col_i++) {
        const rawCell = rowColumns[col_i];
        const offset = cellOffset + rawCell.length - rawCell.trimStart().length;
        cellOffset += rawCell.length + 1;
        let cell = rawCell.trim();
        let width: number;

        // If it's the separator row, parse down the dashes and remember the alignment colons
        // so that they can be put back on the outer edges of the separator cell on output
        if (row_i === 1) {
          this.separatorColons[col_i] = {
            left: cell.startsWith(':'),
            right: cell.length > 1 && cell.endsWith(':'),
          };
          cell = cell.replace(/^:|:$/g, '').replace(/-+/g, '-');
          width = computeWidth(cell);
        } else {
          // Measure the original content, but keep the projection token for formatting.
          width = computeWidth(getSourceCell(cell, offset));
        }

        this.cells[row_i][col_i] = { text: cell, width };
      }
    }

    // Remove leading and trailing rows if they are empty.
    this.getColumnWidths();

    if (this.columnWidths[0] === 0) {
      for (let row_i = 0, row_l = this.cells.length; row_i < row_l; row_i++) {
        this.cells[row_i].shift();
      }
      this.separatorColons.shift();
    }

    this.getColumnWidths();

    // Check to see if the last item in column widths is empty
    if (this.columnWidths[this.columnWidths.length - 1] === 0) {
      for (let row_i = 0, row_l = this.cells.length; row_i < row_l; row_i++) {
        if (this.cells[row_i].length === this.columnWidths.length) {
          this.cells[row_i].pop();
        }
      }
    }

    this.getColumnWidths();
  }

  private addMissingCellColumns() {
    for (let row_i = 0, row_l = this.cells.length; row_i < row_l; row_i++) {
      for (let col_i = 0, col_l = this.columnWidths.length; col_i < col_l; col_i++) {
        if (typeof this.cells[row_i][col_i] === 'undefined') {
          this.cells[row_i][col_i] = { text: '', width: 0 };
        }
      }
    }
  }

  private trimStartOfLineContent(tableRow: string): string {
    if (!this.startOfLine) {
      return tableRow;
    }

    // just preceeded by whitespace...
    if (this.startOfLine.trim() === '') {
      return tableRow.startsWith(this.startOfLine) ? tableRow.slice(this.startOfLine.length) : tableRow;
    }

    // blockqoute
    const level = countInstances(this.startOfLine, '>');
    let levelsTraversed = 0;
    // remove all whitespace prior to | while still before the level is exceeded to make sure they all have the same start of line
    let i = 0;
    while (i < tableRow.length) {
      const char = tableRow.charAt(i);
      if (char === '>') {
        levelsTraversed++
      } else if (char === '|') { // found the start of the table, so we trim up to here
        break;
      } else if (char.trim() !== '') { // something is wrong, so we need to stop here
        throw new Error(getTextInLanguage('logs.unexpected-pre-table-content').replace('{TABLE_ROW}', tableRow).replace('{START_OF_LINE}', this.startOfLine));
        break;
      }

      if (levelsTraversed > level) {
        break;
      }

      i++;
    }

    return tableRow.substring(i);
  }

  private padCellsForOutput() {
    for (let row_i = 0, row_l = this.cells.length; row_i < row_l; row_i++) {
      const padChar = (row_i !== 1) ? ' ' : '-';
      for (let col_i = 0, col_l = this.cells[row_i].length; col_i < col_l; col_i++) {
        const strLen = this.cells[row_i][col_i].width;
        if (strLen < this.columnWidths[col_i]) {
          this.cells[row_i][col_i].text += padChar.repeat(this.columnWidths[col_i] - strLen);
        }
      }
    }
  }

  public formatTable(table: string, startOflineContent: string, getSourceCell: (cell: string, offset: number) => string = (cell) => cell) {
    this.startOfLine = startOflineContent;
    this.importTable(table, getSourceCell);
    this.getColumnWidths();
    this.addMissingCellColumns();
    this.padCellsForOutput();

    // Header
    this.outputTable = '| ';
    this.outputTable += this.cells[0].map((cell) => cell.text).join(' | ');
    this.outputTable += ' |\n';
    this.outputTable += startOflineContent;

    // Separator
    // an alignment colon takes the place of the dash on the outer edge of the cell it belongs to
    this.outputTable += '|';
    this.outputTable += this.cells[1].map((cell, col_i) => {
      const colons = this.separatorColons[col_i];
      return (colons?.left ? ':' : '-') + cell.text + (colons?.right ? ':' : '-');
    }).join('|');
    this.outputTable += '|\n';

    for (let row_i = 2, row_l = this.cells.length; row_i < row_l; row_i++) {
      this.outputTable += startOflineContent;
      this.outputTable += '| ';
      this.outputTable += this.cells[row_i].map((cell) => cell.text).join(' | ');
      this.outputTable += ' |\n';
    }

    // Remove trailing empty lines
    this.outputTable = this.outputTable.replace(/\n+$/, '');

    return this.outputTable;
  }
}

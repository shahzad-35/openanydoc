// Converts a file between CSV, Excel and JSON in the browser, for the conversion pages (/excel-to-csv, /csv-to-excel,
// /excel-to-json, /csv-to-json, /json-to-csv) and the viewers' Convert button. The result is a new File that opens in the viewer
// of its format. Loaded only when a conversion runs, so SheetJS and ExcelJS never weigh on the pages.
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import { translate } from '../i18n'
import type { Locale } from '../i18n'
import { parseCsv } from '../parseCsv'
import { findTableFormat } from '../viewers'
import type { ConversionTarget, Viewer } from '../viewers'
import { columnLabel } from './DataTable'
import { loadExcelJs } from './excel/excelStyles'
import { isPlainObject, parseJsonText } from './json/jsonModel'
import type { JsonValue } from './json/jsonModel'
import { YAML_TOO_LARGE_MESSAGE, isYamlWithinSizeLimit } from './json/jsonFormats'
import { isBigNumber } from './json/jsonTools'
import { buildDownloadName } from './registry'

export type CellValue = string | number | boolean | Date | null
// One sheet of the input (a CSV or JSON file is one table), header row first.
type InputTable = { sheetName: string; rows: CellValue[][] }
type ReadResult = { status: 'error'; message: string } | { status: 'ok'; tables: InputTable[] }

// Only plain decimals become numbers; "007", phone numbers and long IDs stay text so nothing is lost.
const PLAIN_NUMBER_PATTERN = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/
export const OUTPUT_FORMATS = {
  csv: { extension: '.csv', mimeType: 'text/csv' },
  xlsx: { extension: '.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  json: { extension: '.json', mimeType: 'application/json' },
}

export function readNumberOrText(text: string): CellValue {
  return PLAIN_NUMBER_PATTERN.test(text) ? Number(text) : text
}

export function getCellText(value: CellValue) {
  if (value === null) return ''
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

// { a: { b: 1 }, tags: ['x'] } -> { 'a.b': 1, 'tags.0': 'x' }. An empty object or list stays as its JSON text.
function flattenToDotKeys(value: JsonValue, keyPrefix: string, flatRecord: Map<string, string>) {
  const isContainerWithEntries = (Array.isArray(value) || isPlainObject(value)) && Object.keys(value).length > 0
  if (!isContainerWithEntries) {
    flatRecord.set(keyPrefix, value === null ? '' : isBigNumber(value) ? value.rawJSON : typeof value === 'object' ? JSON.stringify(value) : String(value))
    return
  }
  for (const [key, child] of Object.entries(value as object)) flattenToDotKeys(child as JsonValue, keyPrefix === '' ? key : `${keyPrefix}.${key}`, flatRecord)
}

// A list of objects (or one object) as a table whose columns are the dot-notation keys, in the order they first appear.
export function readJsonRecordsAsTable(value: JsonValue): CellValue[][] | null {
  const records = Array.isArray(value) ? value : [value]
  if (records.length === 0 || !records.every(isPlainObject)) return null
  const flatRecords = records.map((record) => {
    const flatRecord = new Map<string, string>()
    flattenToDotKeys(record, '', flatRecord)
    return flatRecord
  })
  const columnKeys = [...new Set(flatRecords.flatMap((flatRecord) => [...flatRecord.keys()]))]
  return [columnKeys, ...flatRecords.map((flatRecord) => columnKeys.map((key) => flatRecord.get(key) ?? ''))]
}

// The first list of objects in a document (depth first: every <book> of a <catalog>, the items of a YAML list), or the document
// itself as one record when it holds no list.
function findFirstRecordList(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value
  if (!isPlainObject(value)) return value
  for (const child of Object.values(value)) {
    if (Array.isArray(child) && child.some(isPlainObject)) return child
    if (isPlainObject(child)) {
      const nested = findFirstRecordList(child)
      if (Array.isArray(nested)) return nested
    }
  }
  return value
}

// The largest <table> of an HTML page (most cells), as rows of text; a cell spanning rows or columns repeats its text in each
// cell it covers. Read with the browser's parser into a detached document: nothing runs and nothing is fetched.
function readLargestHtmlTable(htmlText: string): string[][] | null {
  const tables = Array.from(new DOMParser().parseFromString(htmlText, 'text/html').querySelectorAll('table'))
  const largestTable = tables.sort((first, second) => second.querySelectorAll('td, th').length - first.querySelectorAll('td, th').length)[0]
  if (!largestTable) return null
  const grid: string[][] = []
  Array.from(largestTable.rows).forEach((tableRow, rowPosition) => {
    grid[rowPosition] ??= []
    let columnPosition = 0
    for (const cell of Array.from(tableRow.cells)) {
      while (grid[rowPosition][columnPosition] !== undefined) columnPosition++
      const cellText = (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
      for (let rowOffset = 0; rowOffset < Math.max(1, cell.rowSpan); rowOffset++) {
        grid[rowPosition + rowOffset] ??= []
        for (let columnOffset = 0; columnOffset < Math.max(1, cell.colSpan); columnOffset++) grid[rowPosition + rowOffset][columnPosition + columnOffset] = cellText
      }
      columnPosition += Math.max(1, cell.colSpan)
    }
  })
  const columnCount = grid.reduce((widest, row) => Math.max(widest, row.length), 0)
  return grid.filter((row) => row.length > 0).map((row) => Array.from({ length: columnCount }, (_, position) => row[position] ?? ''))
}

// XML, YAML, an HTML table or a SQL script as one table (XML to CSV, YAML to CSV, HTML table to CSV, SQL to CSV).
async function readMarkupTable(file: File, convertTo: ConversionTarget, locale: Locale): Promise<ReadResult> {
  const lowerCaseName = file.name.toLowerCase()
  const text = await file.text()
  const asCells = (rows: string[][]) => (convertTo === 'csv' ? rows : rows.map((row, position) => (position === 0 ? row : row.map(readNumberOrText))))
  try {
    if (lowerCaseName.endsWith('.html') || lowerCaseName.endsWith('.htm')) {
      const rows = readLargestHtmlTable(text)
      return rows && rows.length > 0 ? { status: 'ok', tables: [{ sheetName: '', rows: asCells(rows) }] } : { status: 'error', message: translate(locale, 'convert.noHtmlTable') }
    }
    if (lowerCaseName.endsWith('.sql')) {
      const { readTableFromSqlScript } = await import('./csv/sqliteWasm')
      const { columns, rows } = await readTableFromSqlScript(text)
      return { status: 'ok', tables: [{ sheetName: '', rows: asCells([columns, ...rows]) }] }
    }
    let value: JsonValue
    if (lowerCaseName.endsWith('.xml')) {
      value = (await import('./json/jsonConvert')).xmlToJsonValue(text)
    } else {
      const { CORE_SCHEMA, load } = await import('js-yaml')
      value = (load(text, { schema: CORE_SCHEMA }) ?? null) as JsonValue
      if (!isYamlWithinSizeLimit(value)) throw new Error(YAML_TOO_LARGE_MESSAGE)
    }
    const rows = readJsonRecordsAsTable(findFirstRecordList(value))
    return rows ? { status: 'ok', tables: [{ sheetName: '', rows }] } : { status: 'error', message: translate(locale, 'convert.notATable') }
  } catch (error) {
    return { status: 'error', message: translate(locale, 'convert.markupUnreadable', { reason: error instanceof Error ? error.message : '' }) }
  }
}

// A number in the General format is shown by Excel cut to 11 characters (123456789012 as 1.23457E+11, 1234.5678901234 as
// 1234.56789). Its shown text becomes the full value instead, to Excel's 15 significant digits; numbers with an explicit
// format (dates, percentages, currencies) keep the text the sheet shows. Needs the workbook read with `cellNF`. An OpenDocument
// cell may have no format code but shown text such as "12.5%", which is kept too: only text that is itself a number is replaced.
export function showFullGeneralNumbers(sheet: XLSX.WorkSheet) {
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith('!') || cell.t !== 'n' || (cell.z !== undefined && cell.z !== 'General')) continue
    if (cell.w !== undefined && Number.isNaN(Number(cell.w))) continue
    const fullText = String(Number((cell.v as number).toPrecision(15)))
    if (!fullText.includes('e')) cell.w = fullText
  }
}

// For JSON output, cells keep their type (numbers stay numbers); for CSV and Excel output they are the text the sheet shows.
export async function readInputTables(file: File, contents: ArrayBuffer, inputViewerId: Viewer['id'], convertTo: ConversionTarget, locale: Locale): Promise<ReadResult> {
  if (/\.(xml|ya?ml|html?|sql)$/i.test(file.name)) return readMarkupTable(file, convertTo, locale)
  if (inputViewerId === 'excel') {
    try {
      // UTC: a date cell is a calendar day, not a moment, so it must not move by the visitor's time zone in the ISO text.
      const workbook = XLSX.read(contents, { type: 'array', cellDates: true, cellNF: true, UTC: true })
      const tables = workbook.SheetNames.map((sheetName) => {
        showFullGeneralNumbers(workbook.Sheets[sheetName])
        return {
          sheetName,
          rows: XLSX.utils.sheet_to_json<CellValue[]>(workbook.Sheets[sheetName], { header: 1, raw: convertTo === 'json', defval: convertTo === 'json' ? null : '', blankrows: false, UTC: true }),
        }
      })
      return { status: 'ok', tables }
    } catch {
      return { status: 'error', message: translate(locale, 'convert.readFailed') }
    }
  }
  if (inputViewerId === 'csv') {
    const parsedCsv = parseCsv(contents, findTableFormat(file.name).defaultDelimiter)
    if (parsedCsv.status === 'error') return { status: 'error', message: translate(locale, 'convert.readFailed') }
    const rows = convertTo === 'csv' ? parsedCsv.rows : parsedCsv.rows.map((row, rowPosition) => (rowPosition === 0 ? row : row.map(readNumberOrText)))
    return { status: 'ok', tables: [{ sheetName: '', rows }] }
  }
  const parseResult = await parseJsonText(new TextDecoder().decode(contents), locale)
  if (parseResult.status === 'error') return { status: 'error', message: parseResult.message }
  const rows = readJsonRecordsAsTable(parseResult.value)
  if (!rows) return { status: 'error', message: translate(locale, 'convert.notATable') }
  // A workbook gets number cells (as from a CSV file), so Excel can add them up; CSV text is the same either way.
  return { status: 'ok', tables: [{ sheetName: '', rows: convertTo === 'xlsx' ? rows.map((row, rowPosition) => (rowPosition === 0 ? row : row.map((cell) => readNumberOrText(getCellText(cell))))) : rows }] }
}

// Header cells as object keys: an empty one becomes its column letter, a repeated one gets _2, _3 ...
function buildRecordKeys(headerRow: CellValue[], columnCount: number) {
  const usedKeys = new Set<string>()
  return Array.from({ length: columnCount }, (_, columnPosition) => {
    const baseKey = getCellText(headerRow[columnPosition] ?? null).trim() || columnLabel(columnPosition)
    let key = baseKey
    for (let copyNumber = 2; usedKeys.has(key); copyNumber++) key = `${baseKey}_${copyNumber}`
    usedKeys.add(key)
    return key
  })
}

export function buildRecords(rows: CellValue[][]) {
  const columnCount = rows.reduce((widest, row) => Math.max(widest, row.length), 0)
  const recordKeys = buildRecordKeys(rows[0] ?? [], columnCount)
  return rows.slice(1).map((row) => Object.fromEntries(recordKeys.map((key, columnPosition) => [key, row[columnPosition] ?? null])))
}

export function buildCsvText(rows: CellValue[][], delimiter: string, includeByteOrderMark: boolean) {
  const csvText = Papa.unparse(rows.map((row) => row.map(getCellText)), { delimiter, newline: '\r\n' })
  return `${includeByteOrderMark ? '﻿' : ''}${csvText}\r\n`
}

// One worksheet per table, each with a bold header row and each column as wide as its longest cell (up to 60 characters).
export async function buildXlsxBlob(tables: InputTable[]) {
  const ExcelJS = await loadExcelJs()
  const workbook = new ExcelJS.Workbook()
  for (const { rows, sheetName } of tables) {
    const worksheet = workbook.addWorksheet(sheetName.replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Sheet1')
    worksheet.addRows(rows)
    worksheet.getRow(1).font = { bold: true }
    const columnCount = rows.reduce((widest, row) => Math.max(widest, row.length), 0)
    for (let columnPosition = 0; columnPosition < columnCount; columnPosition++) {
      // A loop, not Math.max(...rows): spreading 100,000+ rows into one call overflows the call stack.
      const longestTextLength = rows.reduce((longest, row) => Math.max(longest, getCellText(row[columnPosition] ?? null).length), 0)
      worksheet.getColumn(columnPosition + 1).width = Math.min(60, Math.max(8, longestTextLength + 2))
    }
  }
  return new Blob([await workbook.xlsx.writeBuffer()])
}

// "sales.xlsx" -> "sales.csv"; a workbook with several sheets adds the sheet's name: "sales-Q2.csv".
function buildConvertedFileName(fileName: string, sheetName: string, hasSeveralSheets: boolean, extension: string) {
  if (!hasSeveralSheets) return buildDownloadName(fileName, false, extension)
  const dotIndex = fileName.lastIndexOf('.')
  const baseName = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName
  return `${baseName}-${sheetName}${extension}`
}

// Excel opens a UTF-8 CSV without a byte order mark as Windows text, which garbles Arabic and other non-Latin letters.
export function hasNonAsciiText(tables: InputTable[]) {
  return tables.some((table) => table.rows.some((row) => row.some((cell) => /[^\p{ASCII}]/u.test(getCellText(cell)))))
}

// The converted file: comma-separated CSV (with a byte order mark when there is non-Latin text), an .xlsx workbook, or JSON
// indented with 2 spaces. Other delimiters, minified JSON and the like are chosen in the viewer it opens in.
async function buildConvertedFile(table: InputTable, convertTo: ConversionTarget, fileName: string) {
  const { mimeType } = OUTPUT_FORMATS[convertTo]
  const contents =
    convertTo === 'csv'
      ? buildCsvText(table.rows, ',', hasNonAsciiText([table]))
      : convertTo === 'xlsx'
        ? await buildXlsxBlob([{ rows: table.rows, sheetName: table.sheetName || fileName.replace(/\.[^.]+$/, '') }])
        : JSON.stringify(buildRecords(table.rows), null, 2)
  return new File([contents], fileName, { type: mimeType })
}

// Converts a file (from a conversion page, or from a viewer with its edits written in) into a file of the `convertTo` format,
// ready to open in that format's viewer. `sheetName` picks a workbook's sheet (the one on screen in the Excel viewer); without
// it, the first sheet is converted. An error is the message to show.
export async function convertForViewer(file: File, inputViewerId: Viewer['id'], convertTo: ConversionTarget, locale: Locale, sheetName = ''): Promise<{ file: File } | { error: string }> {
  // XML to JSON (/xml-to-json): the whole document, read by the browser's own parser, the parser's message when it is not well-formed.
  if (file.name.toLowerCase().endsWith('.xml') && convertTo === 'json') {
    const { xmlToJsonValue } = await import('./json/jsonConvert')
    try {
      const jsonText = JSON.stringify(xmlToJsonValue(await file.text()), null, 2)
      return { file: new File([jsonText], buildDownloadName(file.name, false, '.json'), { type: OUTPUT_FORMATS.json.mimeType }) }
    } catch (error) {
      return { error: translate(locale, 'convert.xmlNotWellFormed', { reason: error instanceof Error ? error.message : '' }) }
    }
  }
  // A failure anywhere below (a damaged table, a file too big for the device's memory) comes back as a message the page shows,
  // never as a silent error.
  try {
    const readResult = await readInputTables(file, await file.arrayBuffer(), inputViewerId, convertTo, locale)
    if (readResult.status === 'error') return { error: readResult.message }
    const { tables } = readResult
    const table = tables.find((sheet) => sheet.sheetName === sheetName) ?? tables[0]
    const fileName = buildConvertedFileName(file.name, table.sheetName, tables.length > 1, OUTPUT_FORMATS[convertTo].extension)
    return { file: await buildConvertedFile(table, convertTo, fileName) }
  } catch (error) {
    return { error: translate(locale, 'convert.failed', { reason: error instanceof Error ? error.message : '' }) }
  }
}

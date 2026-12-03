// The Excel workbook model, shared by the Excel viewer (loaded for viewing) and the Excel editing module (loaded on first
// Edit). Nothing outside src/formats/excel imports this file, so SheetJS and Excel state never reach the CSV or JSON viewers.
//
// The parsed SheetJS workbook is never changed. Like the CSV model, edits are a sparse, immutable layer over it: an original
// row or column keeps its position in the sheet as its id (0, 1, 2 ...), rows and columns added here get negative ids (-1, -2 ...),
// and cells are edited by "rowId:columnId". The workbook is rebuilt once, when it is downloaded.
//
// Formulas are stored (cell.f), never calculated: a formula that came from the file shows the result Excel saved with it, a
// formula typed here shows its formula text and is saved without a result, so the program that opens the file calculates it.

import * as XLSX from 'xlsx'
import type { CSSProperties } from 'react'
import type { CellPosition } from '../DataTable'
import type { ExcelActions } from './excelEditing'
import { isolateText, translate } from '../../i18n'
import type { Locale } from '../../i18n'
import { emptySheetEdits } from './excelEdits'
import type { CellStyle, ExcelEdits, Merge, SheetEdits, SheetRecord } from './excelEdits'
export type { CellPosition, CellStyle, ExcelEdits, Merge, SheetEdits, SheetRecord }

export type SheetVisibility = 'visible' | 'hidden' | 'veryHidden'

export type OriginalSheet = {
  name: string
  worksheet: XLSX.WorkSheet
  rowCount: number
  columnCount: number
  merges: Merge[]
  // Cells that are part of a merged range but not its top-left cell; they are shown blank.
  coveredKeys: ReadonlySet<string>
  visibility: SheetVisibility
  // The rows at the top and columns at the start that stay in place while scrolling (.xlsx and .xlsm only).
  frozen: { rowCount: number; columnCount: number } | null
}

// What the workbook holds besides its cells, for Workbook info. Macros are only noticed, never run.
export type WorkbookInfo = {
  hasMacros: boolean
  // The files other workbooks' formulas point to (.xlsx and .xlsm only).
  externalLinks: string[]
  definedNames: string[]
}

export type ParsedWorkbook = {
  workbook: XLSX.WorkBook
  sheets: OriginalSheet[]
  info: WorkbookInfo
  bookType: XLSX.BookType
  // The file's cell styles by sheet position and "rowId:columnId", filled in after the file is shown (see excelStyles.ts); null
  // while loading, for file types or sizes without styles, and when they could not be read.
  styles: Map<number, Map<string, CellStyle>> | null
  // Set while the styles are being read, so a save made in that moment waits for them instead of dropping them.
  stylesLoading?: Promise<unknown>
}

export type CalculatedValue = string | number | boolean | null
// What a formula works out to: a value, an error text such as #DIV/0!, or nothing when it could not be calculated.
export type FormulaResult = { value: CalculatedValue } | { error: string } | undefined
export type FormulaCalculator = (sheetId: number, rowId: number, columnId: number) => FormulaResult

// Everything the functions below need to read one sheet. With a calculator, formula cells show their calculated value.
export type SheetView = {
  id: number
  original: OriginalSheet | null
  edits: SheetEdits | undefined
  calculator?: FormulaCalculator | null
  originalStyles?: ReadonlyMap<string, CellStyle>
}

export type ExcelExportSource = { parsed: ParsedWorkbook }

export type ExcelPanelTab = 'profile' | 'formulas' | 'search' | 'compare' | 'group'
export type ExcelWorkbookDialog = 'info' | 'print' | 'files'

// What the toolbar menus need to know about the selection.
export type ExcelSelection = {
  activeSheetId: number
  activeSheetName: string
  sheetCount: number
  hasCell: boolean
  hasHeaderRow: boolean
  selectedRowCount: number
  selectedColumnCount: number
  canDeleteSheet: boolean
  // Styles can be changed and saved for .xlsx files whose styles were read; the focus cell's style shows on the buttons.
  canStyle: boolean
  // Why styles cannot be changed (null when they can): not an .xlsx file, still being read, a file too large to read them, or
  // styles the reader could not read.
  stylesUnavailable: 'notXlsx' | 'loading' | 'tooLarge' | 'unreadable' | null
  isBold: boolean
  isItalic: boolean
  isUnderlined: boolean
  isStruckThrough: boolean
  alignment: string | undefined
  isMerged: boolean
  // The View menu's toggles and the open side panel.
  showFormulas: boolean
  showHidden: boolean
  isFilterRowShown: boolean
  panelTab: ExcelPanelTab | null
} | null

// Things the toolbar can ask the viewer to do.
export type ExcelViewerCommands = {
  toggleFindReplace: () => void
  // The viewer's actions as they are now, read when a menu item is chosen.
  getActions: () => ExcelActions
}

export type ParseResult = { status: 'ok'; parsed: ParsedWorkbook } | { status: 'error'; message: string; isPasswordProtected: boolean }

const BOOK_TYPE_BY_EXTENSION: Record<string, XLSX.BookType> = { xlsx: 'xlsx', xlsm: 'xlsm', xls: 'biff8', ods: 'ods' }
const MAX_FULL_SCAN_AREA = 1_000_000

export function cellKey(rowId: number, columnId: number) {
  return `${rowId}:${columnId}`
}

export function parseCellKey(key: string): CellPosition {
  const separatorIndex = key.indexOf(':')
  return { rowId: Number(key.slice(0, separatorIndex)), columnId: Number(key.slice(separatorIndex + 1)) }
}

// ---------------------------------------------------------------- reading a file

// How far a sheet really goes. The range a file declares can be a whole formatted column or sheet, which would make
// a million empty rows, so a huge declared range is replaced by the extent of the cells that exist.
function measureSheet(worksheet: XLSX.WorkSheet) {
  const cellAddresses = Object.keys(worksheet).filter((key) => key[0] !== '!')
  if (cellAddresses.length === 0) return { rowCount: 0, columnCount: 0 }
  const declaredRange = XLSX.utils.decode_range(worksheet['!ref'] ?? 'A1')
  const declaredArea = (declaredRange.e.r + 1) * (declaredRange.e.c + 1)
  if (worksheet['!ref'] && declaredArea <= MAX_FULL_SCAN_AREA) return { rowCount: declaredRange.e.r + 1, columnCount: declaredRange.e.c + 1 }
  let lastRow = 0
  let lastColumn = 0
  for (const address of cellAddresses) {
    const { r, c } = XLSX.utils.decode_cell(address)
    lastRow = Math.max(lastRow, r)
    lastColumn = Math.max(lastColumn, c)
  }
  return { rowCount: lastRow + 1, columnCount: lastColumn + 1 }
}

const MAX_MERGE_AREA = 100_000

function rangeToMerge(range: XLSX.Range): Merge | null {
  if ((range.e.r - range.s.r + 1) * (range.e.c - range.s.c + 1) > MAX_MERGE_AREA) return null
  const rowIds = Array.from({ length: range.e.r - range.s.r + 1 }, (_, offset) => range.s.r + offset)
  const columnIds = Array.from({ length: range.e.c - range.s.c + 1 }, (_, offset) => range.s.c + offset)
  return { rowIds, columnIds }
}

// Every cell a merge covers except its top-left cell.
function findCoveredKeys(merges: readonly Merge[]) {
  const coveredKeys = new Set<string>()
  for (const merge of merges) {
    for (const rowId of merge.rowIds) {
      for (const columnId of merge.columnIds) {
        if (rowId !== merge.rowIds[0] || columnId !== merge.columnIds[0]) coveredKeys.add(cellKey(rowId, columnId))
      }
    }
  }
  return coveredKeys
}

const coveredKeysByMerges = new WeakMap<readonly Merge[], ReadonlySet<string>>()

export function getMerges(sheet: SheetView): readonly Merge[] {
  return sheet.edits?.merges ?? sheet.original?.merges ?? []
}

export function getCoveredKeys(sheet: SheetView) {
  const merges = getMerges(sheet)
  let coveredKeys = coveredKeysByMerges.get(merges)
  if (!coveredKeys) {
    coveredKeys = findCoveredKeys(merges)
    coveredKeysByMerges.set(merges, coveredKeys)
  }
  return coveredKeys
}

// SheetJS prints warnings (an ODS number format it cannot read) to the console; they are not errors of this app.
function readWithoutConsoleNoise(contents: ArrayBuffer) {
  const originalConsoleError = console.error
  console.error = () => {}
  try {
    // `bookFiles` keeps the file's parts, read below and dropped before the workbook leaves the worker. `cellStyles` stays off:
    // it would add a style and a blank stub to every cell, so hidden rows and columns are read from the sheet's XML instead.
    return XLSX.read(contents, { type: 'array', cellDates: true, cellNF: true, cellStyles: false, bookVBA: false, bookFiles: true })
  } finally {
    console.error = originalConsoleError
  }
}

type FileParts = Record<string, { content?: Uint8Array } | undefined>

function readPartText(fileParts: FileParts | undefined, path: string) {
  const content = fileParts?.[path]?.content
  return content ? new TextDecoder().decode(content) : ''
}

const readXmlAttribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

// Frozen panes and hidden rows and columns, from a sheet's XML (.xlsx and .xlsm). Hidden rows and columns are written into the
// worksheet's !rows and !cols, where SheetJS keeps them and the save code already copies them from.
function readSheetLayout(sheetXml: string, worksheet: XLSX.WorkSheet, rowCount: number, columnCount: number): OriginalSheet['frozen'] {
  const rows: XLSX.RowInfo[] = []
  for (const [rowTag] of sheetXml.matchAll(/<row\s[^>]*\shidden="(?:1|true)"[^>]*>/g)) {
    const rowIndex = Number(readXmlAttribute(rowTag, 'r')) - 1
    if (rowIndex >= 0 && rowIndex < rowCount) rows[rowIndex] = { hidden: true }
  }
  const columns: XLSX.ColInfo[] = []
  for (const [columnTag] of sheetXml.matchAll(/<col\s[^>]*\shidden="(?:1|true)"[^>]*>/g)) {
    // A file often hides every unused column at once (min 10, max 16384); only the columns the sheet has are kept.
    const lastIndex = Math.min(Number(readXmlAttribute(columnTag, 'max')), columnCount) - 1
    for (let columnIndex = Number(readXmlAttribute(columnTag, 'min')) - 1; columnIndex <= lastIndex; columnIndex++) columns[columnIndex] = { hidden: true }
  }
  if (rows.length > 0) worksheet['!rows'] = rows
  if (columns.length > 0) worksheet['!cols'] = columns
  const paneTag = /<pane\s[^>]*>/.exec(sheetXml)?.[0]
  if (!paneTag || !readXmlAttribute(paneTag, 'state')?.startsWith('frozen')) return null
  const frozen = { rowCount: Number(readXmlAttribute(paneTag, 'ySplit') ?? 0), columnCount: Number(readXmlAttribute(paneTag, 'xSplit') ?? 0) }
  return frozen.rowCount > 0 || frozen.columnCount > 0 ? frozen : null
}

// The file names other workbooks are linked by: each external link part has a relationship whose target is that file.
function readExternalLinks(fileParts: FileParts | undefined, partPaths: readonly string[]) {
  return partPaths.flatMap((path) => {
    const match = /^xl\/externalLinks\/(externalLink\d+\.xml)$/.exec(path)
    if (!match) return []
    const target = readXmlAttribute(/<Relationship\s[^>]*>/.exec(readPartText(fileParts, `xl/externalLinks/_rels/${match[1]}.rels`))?.[0] ?? '', 'Target')
    return target ? [decodeURIComponent(target.replace(/^file:\/+/, ''))] : []
  })
}

const VISIBILITY_BY_HIDDEN_FLAG: Record<number, SheetVisibility> = { 0: 'visible', 1: 'hidden', 2: 'veryHidden' }

// Reads the file into sheets; throws when SheetJS cannot read it. Runs in excelParse.worker.ts (and here when the worker cannot start).
export function readWorkbookFile(contents: ArrayBuffer, fileName: string): ParsedWorkbook {
  const workbook = readWithoutConsoleNoise(contents)
  const bookParts = workbook as XLSX.WorkBook & { files?: FileParts; keys?: string[] }
  const fileParts = bookParts.files
  const partPaths = bookParts.keys ?? []
  // Each sheet's XML part, found through the relationship id the workbook lists it with.
  const sheetPathByRelationshipId = new Map<string, string>()
  for (const [relationshipTag] of readPartText(fileParts, 'xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)) {
    const target = readXmlAttribute(relationshipTag, 'Target') ?? ''
    sheetPathByRelationshipId.set(readXmlAttribute(relationshipTag, 'Id') ?? '', target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  }
  const sheets = workbook.SheetNames.map((name, sheetIndex): OriginalSheet => {
    const worksheet = workbook.Sheets[name]
    const merges = (worksheet['!merges'] ?? []).flatMap((range) => rangeToMerge(range) ?? [])
    const size = measureSheet(worksheet)
    const sheetProperties = workbook.Workbook?.Sheets?.[sheetIndex] as { Hidden?: number; id?: string } | undefined
    const sheetXml = readPartText(fileParts, sheetPathByRelationshipId.get(sheetProperties?.id ?? '') ?? '')
    const frozen = sheetXml ? readSheetLayout(sheetXml, worksheet, size.rowCount, size.columnCount) : null
    return { name, worksheet, ...size, merges, coveredKeys: findCoveredKeys(merges), visibility: VISIBILITY_BY_HIDDEN_FLAG[sheetProperties?.Hidden ?? 0] ?? 'visible', frozen }
  })
  const info: WorkbookInfo = {
    hasMacros: partPaths.some((path) => /vbaProject\.bin$|_VBA_PROJECT/i.test(path)),
    externalLinks: readExternalLinks(fileParts, partPaths),
    definedNames: ((workbook.Workbook?.Names ?? []) as (XLSX.DefinedName & { Hidden?: boolean })[]).filter((definedName) => !definedName.Hidden && !definedName.Name.startsWith('_xlnm.')).map((definedName) => definedName.Name),
  }
  // The file's parts are large and only needed above; they must not be copied out of the worker.
  delete bookParts.files
  delete bookParts.keys
  const extension = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase()
  return { workbook, sheets, info, bookType: BOOK_TYPE_BY_EXTENSION[extension] ?? 'xlsx', styles: null }
}

// SheetJS says "File is password-protected" for every encrypted .xlsx, .xls and .ods file.
export const isPasswordProtectedReason = (reason: string) => /password-protected/i.test(reason)

// `reason` is SheetJS's own message; empty when it gave none.
export function describeUnreadableWorkbook(reason: string, locale: Locale): ParseResult {
  if (isPasswordProtectedReason(reason)) return { status: 'error', message: translate(locale, 'excel.msg.passwordProtected'), isPasswordProtected: true }
  return { status: 'error', message: translate(locale, 'excel.msg.cannotReadWorkbook', { reason: isolateText(reason || translate(locale, 'excel.msg.unknownError')) }), isPasswordProtected: false }
}

export function parseWorkbook(contents: ArrayBuffer, fileName: string, locale: Locale = 'en'): ParseResult {
  try {
    return { status: 'ok', parsed: readWorkbookFile(contents, fileName) }
  } catch (error) {
    return describeUnreadableWorkbook(error instanceof Error ? error.message : '', locale)
  }
}

// ---------------------------------------------------------------- edits and sheets

export function getSheetRecords(parsed: ParsedWorkbook, edits: ExcelEdits): readonly SheetRecord[] {
  return edits.sheets ?? parsed.sheets.map((sheet, index) => ({ id: index, name: sheet.name }))
}

export function getSheetView(parsed: ParsedWorkbook, edits: ExcelEdits, sheetId: number, calculator?: FormulaCalculator | null): SheetView {
  return { id: sheetId, original: sheetId >= 0 ? (parsed.sheets[sheetId] ?? null) : null, edits: edits.bySheetId.get(sheetId), calculator, originalStyles: parsed.styles?.get(sheetId) }
}

function range(count: number) {
  return Array.from({ length: count }, (_, index) => index)
}

export function getRowIds(sheet: SheetView) {
  return sheet.edits?.rowIds?.slice() ?? range(sheet.original?.rowCount ?? 0)
}

export function getColumnIds(sheet: SheetView) {
  return sheet.edits?.columnIds?.slice() ?? range(sheet.original?.columnCount ?? 0)
}

function withSheetEdits(edits: ExcelEdits, sheetId: number, change: (sheetEdits: SheetEdits) => SheetEdits): ExcelEdits {
  const currentSheetEdits = edits.bySheetId.get(sheetId) ?? emptySheetEdits
  const changedSheetEdits = change(currentSheetEdits)
  if (changedSheetEdits === currentSheetEdits) return edits
  return { ...edits, bySheetId: new Map(edits.bySheetId).set(sheetId, changedSheetEdits) }
}

// ---------------------------------------------------------------- reading cells

export function readOriginalCell(sheet: SheetView, rowId: number, columnId: number): XLSX.CellObject | undefined {
  if (!sheet.original || rowId < 0 || columnId < 0) return undefined
  return sheet.original.worksheet[XLSX.utils.encode_cell({ r: rowId, c: columnId })]
}

export function readCell(sheet: SheetView, rowId: number, columnId: number): XLSX.CellObject | undefined {
  const key = cellKey(rowId, columnId)
  if (sheet.edits?.cells.has(key)) return sheet.edits.cells.get(key) ?? undefined
  return readOriginalCell(sheet, rowId, columnId)
}

export function formatCellText(cell: XLSX.CellObject | undefined) {
  if (!cell || cell.t === 'z') return ''
  if (cell.v === undefined || cell.v === null) return cell.f ? `=${cell.f}` : ''
  if (cell.w !== undefined) return cell.w
  try {
    return XLSX.utils.format_cell(cell)
  } catch {
    return String(cell.v)
  }
}

// The text a calculated formula cell shows, formatted with the cell's own number format.
function formatFormulaResult(result: NonNullable<FormulaResult>, cell: XLSX.CellObject) {
  if ('error' in result) return result.error
  const { value } = result
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'string') return value
  try {
    return XLSX.SSF.format(typeof cell.z === 'string' ? cell.z : 'General', value)
  } catch {
    return String(value)
  }
}

export function getCellText(sheet: SheetView, rowId: number, columnId: number) {
  const key = cellKey(rowId, columnId)
  const isEdited = sheet.edits?.cells.has(key) ?? false
  if (!isEdited && getCoveredKeys(sheet).has(key)) return ''
  const cell = isEdited ? (sheet.edits?.cells.get(key) ?? undefined) : readOriginalCell(sheet, rowId, columnId)
  const result = cell?.f ? sheet.calculator?.(sheet.id, rowId, columnId) : undefined
  return cell && result ? formatFormulaResult(result, cell) : formatCellText(cell)
}

const NUMBER_FORMAT_COLORS: Record<string, string> = { black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#008000', magenta: '#ff00ff', red: '#ff0000', white: '#ffffff', yellow: '#ffff00' }

// The colour a number format gives a number, as in "$#,##0;[Red]-$#,##0": the section for positive, negative or zero values
// is picked the way Excel does (negative falls back to the first section, zero too), and its [Colour] is returned.
export function getNumberFormatColor(sheet: SheetView, rowId: number, columnId: number) {
  const key = cellKey(rowId, columnId)
  const cell = sheet.edits?.cells.has(key) ? (sheet.edits.cells.get(key) ?? undefined) : readOriginalCell(sheet, rowId, columnId)
  if (!cell || typeof cell.z !== 'string' || !cell.z.includes('[')) return undefined
  const result = cell.f ? sheet.calculator?.(sheet.id, rowId, columnId) : undefined
  const value = result ? ('value' in result ? result.value : null) : cell.v
  if (typeof value !== 'number') return undefined
  const sections = cell.z.split(';')
  const section = (value < 0 ? sections[1] : value === 0 ? sections[2] : undefined) ?? sections[0]
  const colorName = /\[(black|blue|cyan|green|magenta|red|white|yellow)\]/i.exec(section)?.[1]
  return colorName ? NUMBER_FORMAT_COLORS[colorName.toLowerCase()] : undefined
}

const twoDigits = (number: number) => String(number).padStart(2, '0')

// A cell's value as plain text, for filters and the column profile: numbers without their number format and dates as yyyy-mm-dd,
// so "1,234.50" filters as 1234.5 and dates sort in order. Text and formula results are as shown.
export function getCellValueText(sheet: SheetView, rowId: number, columnId: number) {
  const cell = readCell(sheet, rowId, columnId)
  if (cell && !cell.f && !getCoveredKeys(sheet).has(cellKey(rowId, columnId))) {
    if (cell.v instanceof Date) return cell.v.toISOString().slice(0, 10)
    if (typeof cell.v === 'number') {
      const format = typeof cell.z === 'string' ? cell.z : 'General'
      if (format === 'General' || !XLSX.SSF.is_date(format)) return String(cell.v)
      const date = XLSX.SSF.parse_date_code(cell.v)
      return `${date.y}-${twoDigits(date.m)}-${twoDigits(date.d)}`
    }
  }
  return getCellText(sheet, rowId, columnId)
}

// A cell's note (Excel comment), or null.
export function getCellNote(sheet: SheetView, rowId: number, columnId: number) {
  const comments = readCell(sheet, rowId, columnId)?.c
  return comments && comments.length > 0 ? comments.map((comment) => comment.t).join('\n') : null
}

export function getOriginalCellText(sheet: SheetView, rowId: number, columnId: number) {
  if (sheet.original?.coveredKeys.has(cellKey(rowId, columnId))) return ''
  return formatCellText(readOriginalCell(sheet, rowId, columnId))
}

// What the value bar shows while editing: a formula as typed, other cells as displayed.
export function getCellEditText(sheet: SheetView, rowId: number, columnId: number) {
  const cell = readCell(sheet, rowId, columnId)
  return cell?.f ? `=${cell.f}` : getCellText(sheet, rowId, columnId)
}

function isSameCell(firstCell: XLSX.CellObject | undefined, secondCell: XLSX.CellObject | undefined) {
  if (JSON.stringify(firstCell?.s) !== JSON.stringify(secondCell?.s) || JSON.stringify(firstCell?.l) !== JSON.stringify(secondCell?.l)) return false
  const firstIsBlank = !firstCell || firstCell.t === 'z'
  const secondIsBlank = !secondCell || secondCell.t === 'z'
  if (firstIsBlank || secondIsBlank) return firstIsBlank && secondIsBlank
  return firstCell.t === secondCell.t && firstCell.v === secondCell.v && firstCell.f === secondCell.f && firstCell.z === secondCell.z
}

export function readStyle(sheet: SheetView, rowId: number, columnId: number): CellStyle | undefined {
  const key = cellKey(rowId, columnId)
  if (sheet.edits?.cells.has(key)) return sheet.edits.cells.get(key)?.s as CellStyle | undefined
  return sheet.originalStyles?.get(key)
}

// The cell as the file has it, with its style.
function readOriginalCellWithStyle(sheet: SheetView, rowId: number, columnId: number): XLSX.CellObject | undefined {
  const cell = readOriginalCell(sheet, rowId, columnId)
  const style = sheet.originalStyles?.get(cellKey(rowId, columnId))
  return style ? { ...(cell ?? { t: 'z' }), s: style } : cell
}

const argbToCss = (color: { argb?: string } | undefined) => (color?.argb ? `#${color.argb.slice(-6)}` : undefined)

// The CSS for a cell's style, or undefined when it has nothing to show.
export function cssForStyle(style: CellStyle | undefined): CSSProperties | undefined {
  if (!style) return undefined
  const css: CSSProperties = {}
  const { font, fill, alignment } = style
  const fillColor = fill?.type === 'pattern' && fill.pattern === 'solid' ? argbToCss(fill.fgColor) : undefined
  if (fillColor) css.backgroundColor = fillColor
  const textColor = argbToCss(font?.color)
  // Excel's automatic text colour is black, which stays readable on any fill; in dark mode the page's own colour is light.
  // A file's own text colour on an unfilled cell (Excel's link blue, a dark red) is lightened toward white in dark mode only,
  // keeping its hue but staying readable on the dark page (light-dark() follows the workbench's color-scheme).
  if (textColor) css.color = fillColor ? textColor : `light-dark(${textColor}, color-mix(in srgb, ${textColor} 35%, #ffffff))`
  else if (fillColor) css.color = '#000000'
  if (font?.bold) css.fontWeight = 700
  if (font?.italic) css.fontStyle = 'italic'
  if (font?.underline || font?.strike) css.textDecoration = [font.underline ? 'underline' : '', font.strike ? 'line-through' : ''].join(' ').trim()
  if (font?.size) css.fontSize = `${Math.round((font.size / 11) * 14)}px`
  if (alignment?.horizontal === 'left' || alignment?.horizontal === 'center' || alignment?.horizontal === 'right') css.textAlign = alignment.horizontal
  if (alignment?.indent) css.textIndent = `${alignment.indent * 10}px`
  if (font?.name) css.fontFamily = `"${font.name}", system-ui, sans-serif`
  const { border } = style
  for (const [side, cssProperty] of [['top', 'borderTop'], ['bottom', 'borderBottom'], ['left', 'borderLeft'], ['right', 'borderRight']] as const) {
    const edge = border?.[side]
    if (edge?.style) css[cssProperty] = `1px solid ${argbToCss(edge.color) ?? '#000000'}`
  }
  return Object.keys(css).length > 0 ? css : undefined
}

// ---------------------------------------------------------------- typing into a cell

const SERIAL_BASE_MS = Date.UTC(1899, 11, 30)
const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/
const NUMBER_TEXT = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i
const GROUPED_NUMBER_TEXT = /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/

// A date typed as 2026-03-15 (or with a time) becomes a date serial number with a date format, as Excel stores dates.
function parseDateText(text: string) {
  const match = DATE_TEXT.exec(text.trim())
  if (!match) return null
  const [, year, month, day, hour, minute, second] = match
  const milliseconds = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour ?? 0), Number(minute ?? 0), Number(second ?? 0))
  if (Number.isNaN(milliseconds) || new Date(milliseconds).getUTCMonth() !== Number(month) - 1) return null
  return { serial: (milliseconds - SERIAL_BASE_MS) / 86_400_000, hasTime: hour !== undefined }
}

function parseNumberText(text: string) {
  const trimmedText = text.trim()
  const isPercent = trimmedText.endsWith('%')
  const numberText = (isPercent ? trimmedText.slice(0, -1) : trimmedText).trim()
  if (!NUMBER_TEXT.test(numberText) && !GROUPED_NUMBER_TEXT.test(numberText)) return null
  const value = Number(numberText.replaceAll(',', ''))
  const decimalCount = numberText.split('.')[1]?.replace(/e.*$/i, '').length ?? 0
  return Number.isFinite(value) ? { value, isPercent, decimalCount } : null
}

export type CellInputResult = { cell: XLSX.CellObject | null } | { error: string }

// Turns what was typed into a cell of the right type, keeping the number format the cell already had. A cell formatted as a
// number or a date refuses text, with a message that says what to type instead.
export function parseCellInput(text: string, currentCell: XLSX.CellObject | undefined, locale: Locale = 'en'): CellInputResult {
  if (text.trim() === '') return { cell: null }
  const currentFormat = typeof currentCell?.z === 'string' ? currentCell.z : undefined
  const withFormat = (cell: XLSX.CellObject, format: string | undefined): XLSX.CellObject => (format && format !== 'General' ? { ...cell, z: format } : cell)

  if (text.startsWith('=') && text.length > 1) return { cell: withFormat({ t: 'n', f: text.slice(1) }, currentFormat) }
  if (text.startsWith("'")) return { cell: { t: 's', v: text.slice(1) } }
  if (currentFormat === '@') return { cell: { t: 's', v: text, z: '@' } }

  const upperCaseText = text.trim().toUpperCase()
  if (upperCaseText === 'TRUE' || upperCaseText === 'FALSE') return { cell: { t: 'b', v: upperCaseText === 'TRUE' } }

  const number = parseNumberText(text)
  const date = parseDateText(text)
  const isDateFormat = currentFormat !== undefined && XLSX.SSF.is_date(currentFormat)
  const isNumberFormat = currentFormat !== undefined && currentFormat !== 'General' && !isDateFormat

  if (isDateFormat) {
    if (date) return { cell: { t: 'n', v: date.serial, z: date.hasTime && !currentFormat.includes('h') ? 'yyyy-mm-dd hh:mm:ss' : currentFormat } }
    if (number && !number.isPercent) return { cell: { t: 'n', v: number.value, z: currentFormat } }
    return { error: translate(locale, 'excel.msg.dateCellRefusesText') }
  }
  if (isNumberFormat) {
    if (!number) return { error: translate(locale, 'excel.msg.numberCellRefusesText') }
    const isPercentFormat = currentFormat.includes('%')
    const value = number.isPercent || isPercentFormat ? number.value / 100 : number.value
    return { cell: { t: 'n', v: value, z: currentFormat } }
  }
  if (number) return { cell: number.isPercent ? { t: 'n', v: number.value / 100, z: `0${number.decimalCount > 0 ? `.${'0'.repeat(number.decimalCount)}` : ''}%` } : { t: 'n', v: number.value } }
  if (date) return { cell: { t: 'n', v: date.serial, z: date.hasTime ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd' } }
  return { cell: { t: 's', v: text } }
}

// ---------------------------------------------------------------- changing cells

// Sets many cells as one change (one undo step). A cell set back to what the file has is no longer an edit.
export function withCells(edits: ExcelEdits, parsed: ParsedWorkbook, sheetId: number, newCells: Iterable<[CellPosition, XLSX.CellObject | null]>): ExcelEdits {
  return withSheetEdits(edits, sheetId, (sheetEdits) => {
    const sheet: SheetView = { id: sheetId, original: sheetId >= 0 ? (parsed.sheets[sheetId] ?? null) : null, edits: sheetEdits, originalStyles: parsed.styles?.get(sheetId) }
    let nextCells: Map<string, XLSX.CellObject | null> | null = null
    for (const [{ rowId, columnId }, newCellWithoutStyle] of newCells) {
      const key = cellKey(rowId, columnId)
      const currentCells = nextCells ?? sheetEdits.cells
      const currentStyle = currentCells.has(key) ? (currentCells.get(key)?.s as CellStyle | undefined) : sheet.originalStyles?.get(key)
      const currentCell = currentCells.has(key) ? currentCells.get(key) : readOriginalCellWithStyle(sheet, rowId, columnId)
      // A new value keeps the cell's style, and clearing a cell clears its value only, as in Excel.
      const newCellWithStyle = newCellWithoutStyle === null ? (currentStyle ? ({ t: 'z', s: currentStyle } as XLSX.CellObject) : null) : newCellWithoutStyle.s === undefined && currentStyle ? { ...newCellWithoutStyle, s: currentStyle } : newCellWithoutStyle
      // A note stays on its cell when the value changes, as in Excel.
      const newCell = newCellWithStyle && currentCell?.c && !newCellWithStyle.c ? { ...newCellWithStyle, c: currentCell.c } : newCellWithStyle
      if (isSameCell(currentCell ?? undefined, newCell ?? undefined)) continue
      nextCells ??= new Map(sheetEdits.cells)
      if (isSameCell(readOriginalCellWithStyle(sheet, rowId, columnId), newCell ?? undefined)) nextCells.delete(key)
      else nextCells.set(key, newCell)
    }
    return nextCells ? { ...sheetEdits, cells: nextCells } : sheetEdits
  })
}

// Changes the style of the given cells as one change. `change` gets a cell's current style and returns the new one.
export function withCellStyle(edits: ExcelEdits, parsed: ParsedWorkbook, sheet: SheetView, positions: CellPosition[], change: (style: CellStyle, position: CellPosition) => CellStyle, resetNumberFormat = false): ExcelEdits {
  const styledCells = positions.map((position): [CellPosition, XLSX.CellObject] => {
    const { w: _formattedText, ...cell } = readCell(sheet, position.rowId, position.columnId) ?? ({ t: 'z' } as XLSX.CellObject)
    const styledCell = { ...cell, s: change(readStyle(sheet, position.rowId, position.columnId) ?? {}, position) } as XLSX.CellObject
    return [position, resetNumberFormat ? { ...styledCell, z: undefined } : styledCell]
  })
  return withCells(edits, parsed, sheet.id, styledCells)
}

// One more or one fewer decimal place in a number format ("0.00" -> "0.0", "General" -> "0.0", "\"Rs \"#,##0" -> "\"Rs \"#,##0.0").
// Text, dates and a format that is already at 0 decimals going down are returned as they are.
export function changeDecimalPlaces(format: string, delta: 1 | -1) {
  if (format === '@' || (format !== 'General' && XLSX.SSF.is_date(format))) return format
  const baseFormat = format === 'General' ? '0' : format
  // Quoted text such as "Rs " is blanked out so its letters are never taken for digits.
  const masked = baseFormat.replace(/"[^"]*"/g, (quoted) => ' '.repeat(quoted.length))
  const match = /[0#?]+(?:\.(0+))?/.exec(masked)
  if (!match) return format
  const decimalCount = match[1]?.length ?? 0
  const newCount = Math.max(0, decimalCount + delta)
  if (newCount === decimalCount) return format
  const integerPart = match[0].split('.')[0]
  const replacement = integerPart + (newCount > 0 ? `.${'0'.repeat(newCount)}` : '')
  return baseFormat.slice(0, match.index) + replacement + baseFormat.slice(match.index + match[0].length)
}

// Sets a number format on the cells that have a value; `format` can be a function of the cell's current format.
export function withNumberFormat(edits: ExcelEdits, parsed: ParsedWorkbook, sheet: SheetView, positions: CellPosition[], format: string | ((currentFormat: string, cell: XLSX.CellObject) => string)): ExcelEdits {
  const changedCells: [CellPosition, XLSX.CellObject][] = []
  for (const position of positions) {
    const cell = readCell(sheet, position.rowId, position.columnId)
    if (!cell || cell.t === 'z') continue
    const { w: _formattedText, ...cellWithoutText } = cell
    const newFormat = typeof format === 'function' ? format(typeof cell.z === 'string' ? cell.z : 'General', cell) : format
    changedCells.push([position, newFormat === 'General' ? { ...cellWithoutText, z: undefined } : { ...cellWithoutText, z: newFormat }])
  }
  return withCells(edits, parsed, sheet.id, changedCells)
}

// Changes the text of the text cells among the given ones (formulas are left alone) as one change.
export function withTransformedText(edits: ExcelEdits, parsed: ParsedWorkbook, sheet: SheetView, positions: CellPosition[], transform: (text: string) => string): ExcelEdits {
  const changedCells: [CellPosition, XLSX.CellObject][] = []
  for (const position of positions) {
    const cell = readCell(sheet, position.rowId, position.columnId)
    if (cell?.t !== 's' || cell.f || typeof cell.v !== 'string') continue
    const newText = transform(cell.v)
    if (newText === cell.v) continue
    const { w: _formattedText, r: _richText, h: _html, ...plainCell } = cell
    changedCells.push([position, { ...plainCell, v: newText }])
  }
  return withCells(edits, parsed, sheet.id, changedCells)
}

// Gives the cell a link (or removes it when `address` is empty). The cell's value and style stay.
export function withLink(edits: ExcelEdits, parsed: ParsedWorkbook, sheet: SheetView, position: CellPosition, address: string): ExcelEdits {
  const cell = readCell(sheet, position.rowId, position.columnId) ?? ({ t: 'z' } as XLSX.CellObject)
  const { l: _oldLink, ...cellWithoutLink } = cell
  return withCells(edits, parsed, sheet.id, [[position, address === '' ? cellWithoutLink : { ...cellWithoutLink, l: { Target: address, Tooltip: address } }]])
}

// ---------------------------------------------------------------- rows and columns

type LineKind = 'row' | 'column'

function keepCellsWhere(cells: ReadonlyMap<string, XLSX.CellObject | null>, isKept: (position: CellPosition) => boolean) {
  const keptCells = new Map<string, XLSX.CellObject | null>()
  for (const [key, cell] of cells) {
    if (isKept(parseCellKey(key))) keptCells.set(key, cell)
  }
  return keptCells
}

// Adds `count` blank rows or columns so that the first one lands at `position` in the shown order.
export function withInsertedLines(edits: ExcelEdits, sheet: SheetView, kind: LineKind, position: number, count: number): ExcelEdits {
  return withSheetEdits(edits, sheet.id, (sheetEdits) => {
    const isRow = kind === 'row'
    const shownIds = isRow ? getRowIds(sheet) : getColumnIds(sheet)
    const firstNewId = isRow ? sheetEdits.nextRowId : sheetEdits.nextColumnId
    const newIds = Array.from({ length: count }, (_, index) => firstNewId - index)
    const clampedPosition = Math.max(0, Math.min(position, shownIds.length))
    const nextIds = [...shownIds.slice(0, clampedPosition), ...newIds, ...shownIds.slice(clampedPosition)]
    return isRow
      ? { ...sheetEdits, rowIds: nextIds, nextRowId: firstNewId - count, rowsAdded: sheetEdits.rowsAdded + count }
      : { ...sheetEdits, columnIds: nextIds, nextColumnId: firstNewId - count, columnsAdded: sheetEdits.columnsAdded + count }
  })
}

// Removes rows or columns, with the edits typed into them. Lines added here and then deleted leave no trace.
export function withDeletedLines(edits: ExcelEdits, sheet: SheetView, kind: LineKind, deletedIds: ReadonlySet<number>): ExcelEdits {
  return withSheetEdits(edits, sheet.id, (sheetEdits) => {
    const isRow = kind === 'row'
    const shownIds = isRow ? getRowIds(sheet) : getColumnIds(sheet)
    const nextIds = shownIds.filter((id) => !deletedIds.has(id))
    if (nextIds.length === shownIds.length) return sheetEdits
    const deletedCount = shownIds.length - nextIds.length
    const cells = keepCellsWhere(sheetEdits.cells, (position) => !deletedIds.has(isRow ? position.rowId : position.columnId))
    const addedDeletedCount = [...deletedIds].filter((id) => id < 0).length
    return isRow
      ? { ...sheetEdits, cells, rowIds: nextIds, rowsDeleted: sheetEdits.rowsDeleted + deletedCount - addedDeletedCount, rowsAdded: sheetEdits.rowsAdded - addedDeletedCount }
      : { ...sheetEdits, cells, columnIds: nextIds, columnsDeleted: sheetEdits.columnsDeleted + deletedCount - addedDeletedCount, columnsAdded: sheetEdits.columnsAdded - addedDeletedCount }
  })
}

// Merges the selected rows and columns into one cell, replacing any merge they overlap. Unmerging removes the merge that holds
// the cell. The cells a merge covers keep their values but are not shown.
export function withMergedCells(edits: ExcelEdits, sheet: SheetView, rowIds: readonly number[], columnIds: readonly number[]): ExcelEdits {
  return withSheetEdits(edits, sheet.id, (sheetEdits) => {
    const overlaps = (merge: Merge) => merge.rowIds.some((id) => rowIds.includes(id)) && merge.columnIds.some((id) => columnIds.includes(id))
    const otherMerges = getMerges(sheet).filter((merge) => !overlaps(merge))
    return { ...sheetEdits, merges: [...otherMerges, { rowIds, columnIds }], mergeChanges: sheetEdits.mergeChanges + 1 }
  })
}

export function withUnmergedCell(edits: ExcelEdits, sheet: SheetView, position: CellPosition): ExcelEdits {
  return withSheetEdits(edits, sheet.id, (sheetEdits) => {
    const keptMerges = getMerges(sheet).filter((merge) => !(merge.rowIds.includes(position.rowId) && merge.columnIds.includes(position.columnId)))
    return keptMerges.length === getMerges(sheet).length ? sheetEdits : { ...sheetEdits, merges: keptMerges, mergeChanges: sheetEdits.mergeChanges + 1 }
  })
}

export function findMergeAt(sheet: SheetView, position: CellPosition) {
  return getMerges(sheet).find((merge) => merge.rowIds.includes(position.rowId) && merge.columnIds.includes(position.columnId))
}

export function withColumnWidth(edits: ExcelEdits, sheetId: number, columnId: number, widthPx: number): ExcelEdits {
  return withSheetEdits(edits, sheetId, (sheetEdits) =>
    sheetEdits.columnWidthsPx.get(columnId) === widthPx ? sheetEdits : { ...sheetEdits, columnWidthsPx: new Map(sheetEdits.columnWidthsPx).set(columnId, widthPx) },
  )
}

// ---------------------------------------------------------------- sheets

const FORBIDDEN_SHEET_NAME_CHARACTERS = /[\\/?*[\]:]/

// Excel's rules for a sheet name; returns the problem, or null when the name is fine.
export function validateSheetName(name: string, otherNames: readonly string[], locale: Locale = 'en') {
  if (name.trim() === '') return translate(locale, 'excel.msg.sheetNameEmpty')
  if (name.length > 31) return translate(locale, 'excel.msg.sheetNameTooLong')
  if (FORBIDDEN_SHEET_NAME_CHARACTERS.test(name)) return translate(locale, 'excel.msg.sheetNameForbiddenCharacters')
  if (name.startsWith("'") || name.endsWith("'")) return translate(locale, 'excel.msg.sheetNameApostrophe')
  if (name.toLowerCase() === 'history') return translate(locale, 'excel.msg.sheetNameReserved')
  if (otherNames.some((otherName) => otherName.toLowerCase() === name.toLowerCase())) return translate(locale, 'excel.msg.sheetNameTaken')
  return null
}

export function suggestNewSheetName(sheetRecords: readonly SheetRecord[]) {
  const usedNames = new Set(sheetRecords.map((sheet) => sheet.name.toLowerCase()))
  let number = sheetRecords.length + 1
  while (usedNames.has(`sheet${number}`)) number++
  return `Sheet${number}`
}

export function withAddedSheet(edits: ExcelEdits, currentSheets: readonly SheetRecord[], name: string): { edits: ExcelEdits; newSheetId: number } {
  const newSheetId = edits.nextSheetId
  return {
    edits: { ...edits, sheets: [...currentSheets, { id: newSheetId, name }], nextSheetId: newSheetId - 1, sheetChangeCount: edits.sheetChangeCount + 1 },
    newSheetId,
  }
}

export function withRenamedSheet(edits: ExcelEdits, currentSheets: readonly SheetRecord[], sheetId: number, name: string): ExcelEdits {
  return {
    ...edits,
    sheets: currentSheets.map((sheet) => (sheet.id === sheetId ? { ...sheet, name } : sheet)),
    sheetChangeCount: edits.sheetChangeCount + 1,
  }
}

// Moves a sheet one place left or right in the tab order.
export function withMovedSheet(edits: ExcelEdits, currentSheets: readonly SheetRecord[], sheetId: number, delta: -1 | 1): ExcelEdits {
  const position = currentSheets.findIndex((sheet) => sheet.id === sheetId)
  const newPosition = position + delta
  if (position === -1 || newPosition < 0 || newPosition >= currentSheets.length) return edits
  const reorderedSheets = currentSheets.slice()
  reorderedSheets.splice(newPosition, 0, reorderedSheets.splice(position, 1)[0])
  return { ...edits, sheets: reorderedSheets, sheetChangeCount: edits.sheetChangeCount + 1 }
}

export function withDeletedSheet(edits: ExcelEdits, currentSheets: readonly SheetRecord[], sheetId: number): ExcelEdits {
  const bySheetId = new Map(edits.bySheetId)
  bySheetId.delete(sheetId)
  return { ...edits, sheets: currentSheets.filter((sheet) => sheet.id !== sheetId), bySheetId, sheetChangeCount: edits.sheetChangeCount + 1 }
}

// The cell at an A1 address ("B4", "$B$4") as the sheet shows it now, or null when the sheet has no such cell.
export function findCellByAddress(sheet: SheetView, address: string): CellPosition | null {
  const cleanAddress = address.replaceAll('$', '').toUpperCase()
  if (!/^[A-Z]{1,3}\d+$/.test(cleanAddress)) return null
  const { r: rowPosition, c: columnPosition } = XLSX.utils.decode_cell(cleanAddress)
  const rowId = getRowIds(sheet)[rowPosition]
  const columnId = getColumnIds(sheet)[columnPosition]
  return rowId === undefined || columnId === undefined ? null : { rowId, columnId }
}

// ---------------------------------------------------------------- comparing sheets

export type CellDifference = { rowPosition: number; columnPosition: number; kind: 'added' | 'removed' | 'changed'; before: string; after: string }

// Two sheets cell by cell, by position (A1 with A1), over the larger of the two. A cell is changed when its shown text differs, or
// with `compareFormulas` when its formula does; then the formulas are what is listed. Every difference is counted; the first
// `maxListed` are kept.
export function compareSheetCells(beforeSheet: SheetView, afterSheet: SheetView, compareFormulas: boolean, maxListed: number) {
  const beforeRowIds = getRowIds(beforeSheet)
  const beforeColumnIds = getColumnIds(beforeSheet)
  const afterRowIds = getRowIds(afterSheet)
  const afterColumnIds = getColumnIds(afterSheet)
  const differences: CellDifference[] = []
  const counts = { added: 0, removed: 0, changed: 0 }
  const readSide = (sheet: SheetView, rowIds: number[], columnIds: number[], rowPosition: number, columnPosition: number) => {
    const rowId = rowIds[rowPosition]
    const columnId = columnIds[columnPosition]
    if (rowId === undefined || columnId === undefined) return { text: '', formula: '' }
    const formula = readCell(sheet, rowId, columnId)?.f
    return { text: getCellText(sheet, rowId, columnId), formula: formula ? `=${formula}` : '' }
  }
  for (let rowPosition = 0; rowPosition < Math.max(beforeRowIds.length, afterRowIds.length); rowPosition++) {
    for (let columnPosition = 0; columnPosition < Math.max(beforeColumnIds.length, afterColumnIds.length); columnPosition++) {
      const before = readSide(beforeSheet, beforeRowIds, beforeColumnIds, rowPosition, columnPosition)
      const after = readSide(afterSheet, afterRowIds, afterColumnIds, rowPosition, columnPosition)
      const isFormulaChange = compareFormulas && before.formula !== after.formula
      if (before.text === after.text && !isFormulaChange) continue
      const kind = before.text === '' && before.formula === '' ? 'added' : after.text === '' && after.formula === '' ? 'removed' : 'changed'
      counts[kind]++
      if (differences.length < maxListed) {
        differences.push({ rowPosition, columnPosition, kind, before: isFormulaChange ? before.formula : before.text, after: isFormulaChange ? after.formula : after.text })
      }
    }
  }
  return { differences, counts }
}

// ---------------------------------------------------------------- find and replace

export function textMatches(text: string, findText: string, matchCase: boolean) {
  return matchCase ? text.includes(findText) : text.toLowerCase().includes(findText.toLowerCase())
}

function replaceInText(text: string, findText: string, replacement: string, matchCase: boolean) {
  if (matchCase) return text.split(findText).join(replacement)
  const escapedFindText = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(escapedFindText, 'gi'), () => replacement)
}

// The cells on display whose text contains `findText`, row by row.
export function findMatchingCells(sheet: SheetView, findText: string, matchCase: boolean) {
  const matches: CellPosition[] = []
  if (findText === '') return matches
  const columnIds = getColumnIds(sheet)
  for (const rowId of getRowIds(sheet)) {
    for (const columnId of columnIds) {
      if (textMatches(getCellText(sheet, rowId, columnId), findText, matchCase)) matches.push({ rowId, columnId })
    }
  }
  return matches
}

// Replaces the text in the given cells as one change. Formulas are left alone (their text is a result, not what they hold), and a
// replacement a number-formatted cell refuses is skipped; both are counted so the visitor is told.
export function withReplacedText(
  edits: ExcelEdits,
  parsed: ParsedWorkbook,
  sheet: SheetView,
  positions: CellPosition[],
  findText: string,
  replacement: string,
  matchCase: boolean,
) {
  const replacedCells: [CellPosition, XLSX.CellObject | null][] = []
  let skippedCount = 0
  for (const position of positions) {
    const cell = readCell(sheet, position.rowId, position.columnId)
    if (cell?.f) {
      skippedCount++
      continue
    }
    const result = parseCellInput(replaceInText(getCellText(sheet, position.rowId, position.columnId), findText, replacement, matchCase), cell)
    if ('error' in result) skippedCount++
    else replacedCells.push([position, result.cell])
  }
  return { edits: withCells(edits, parsed, sheet.id, replacedCells), replacedCount: replacedCells.length, skippedCount }
}

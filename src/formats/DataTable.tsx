// The helpers and hooks live beside the component because every format that uses the table needs them together.
/* oxlint-disable react/only-export-components */
import { useVirtualizer } from '@tanstack/react-virtual'
import { isolateText, useT } from '../i18n'
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { CSSProperties, Key, KeyboardEvent, MouseEvent, ReactNode, RefObject } from 'react'

// The table shared by every format that shows rows and columns (CSV, JSON arrays of objects, later Excel). It draws the grid,
// keeps only the rows on screen in the page, and sorts and searches lists of row ids. It owns no data and no editing state:
// the format that uses it keeps the selection and the edits, and tells the table what to show.

export type CellPosition = { rowId: number; columnId: number }
export type SortState = { columnId: number; direction: 'asc' | 'desc' } | null
// One sort, or sort levels (the first decides, the next breaks ties), as the Excel viewer's Sort popover sets them.
type SortSetting = SortState | readonly NonNullable<SortState>[]

function toSortLevels(sort: SortSetting) {
  return sort === null ? [] : 'columnId' in sort ? [sort] : sort
}

const CELL_LINE_HEIGHT_PX = 20
// Rows are at least 28px for a mouse so more data fits on screen, and 36px on touch screens where cells are tapped.
const ROW_HEIGHT_PX = window.matchMedia('(pointer: coarse)').matches ? 36 : 28
const CELL_VERTICAL_PADDING_PX = (ROW_HEIGHT_PX - CELL_LINE_HEIGHT_PX) / 2
const COLUMN_MIN_WIDTH_PX = 80
const COLUMN_MAX_WIDTH_PX = 384
// Room around a cell's text (padding and the column border) and around a header's name (padding, sort arrow, menu button).
const CELL_PADDING_PX = 26
const HEADER_EXTRA_PX = 56
// Only the first rows are measured, so a 120,000-row file opens as fast as a small one.
const ROWS_MEASURED_FOR_WIDTH = 500
// A cell whose text is wider than its column wraps onto more lines, and its row grows to fit, up to this many lines.
const MAX_CELL_LINES = 6
// Measured text is taken as this much wider than the canvas says, both to size a column and to count a cell's lines, so text
// that sets its column's width is counted as one line (without it, phone rows grew to two lines for one-line text).
const TEXT_WIDTH_MARGIN = 1.05
const CELL_FONT = '14px system-ui, sans-serif'
const HEADER_FONT = '600 12px system-ui, sans-serif'
const measuringContext = document.createElement('canvas').getContext('2d')
const ROW_NUMBER_MIN_WIDTH_PX = 56

// Setting a canvas font is slow, so it is set only when it changes: measuring the rows of a big file sets it once.
let measuringFont = ''
function measureTextWidth(text: string, font: string) {
  if (!measuringContext) return 0
  if (measuringFont !== font) {
    measuringContext.font = font
    measuringFont = font
  }
  return measuringContext.measureText(text).width
}

const cellCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function compareCells(firstCell: string, secondCell: string) {
  const firstNumber = Number(firstCell)
  const secondNumber = Number(secondCell)
  const bothAreNumbers =
    firstCell.trim() !== '' && secondCell.trim() !== '' && !Number.isNaN(firstNumber) && !Number.isNaN(secondNumber)
  return bothAreNumbers ? firstNumber - secondNumber : cellCollator.compare(firstCell, secondCell)
}

// 0 -> A, 25 -> Z, 26 -> AA, like the columns of a spreadsheet.
export function columnLabel(columnPosition: number) {
  let label = ''
  for (let remaining = columnPosition + 1; remaining > 0; remaining = Math.floor((remaining - 1) / 26)) {
    label = String.fromCharCode(65 + ((remaining - 1) % 26)) + label
  }
  return label
}

// How many lines a cell's text takes in a column of this width (a close estimate of the browser's wrapping).
function countCellLines(cellText: string, columnWidthPx: number) {
  const textWidthPx = columnWidthPx - CELL_PADDING_PX
  // Most cells are short: nine pixels per character is wider than almost any character at this size.
  if (cellText.length * 9 <= textWidthPx && !cellText.includes('\n')) return 1
  if (!measuringContext) return 1
  let lineCount = 0
  for (const paragraph of cellText.split(/\r\n|\n|\r/)) {
    lineCount += Math.max(1, Math.ceil((measureTextWidth(paragraph, CELL_FONT) * TEXT_WIDTH_MARGIN) / textWidthPx))
    if (lineCount >= MAX_CELL_LINES) return MAX_CELL_LINES
  }
  return lineCount
}

export const getRowNumberColumnWidthPx = (rowCount: number) => Math.max(ROW_NUMBER_MIN_WIDTH_PX, rowCount.toLocaleString('en').length * 10 + 36)

// Each column is as wide as its longest text among the first rows (and its header name), within a minimum and maximum.
// Original text only, so a column does not change width while it is being edited. Rows run from `firstRowId` up to (not
// including) `endRowId`.
export function measureColumnWidthsPx(
  columnIds: number[],
  columnNames: string[],
  firstRowId: number,
  endRowId: number,
  getOriginalText: (rowId: number, columnId: number) => string,
) {
  if (!measuringContext) return columnIds.map(() => COLUMN_MIN_WIDTH_PX)
  const lastMeasuredRowId = Math.min(endRowId, firstRowId + ROWS_MEASURED_FOR_WIDTH)
  return columnIds.map((columnId, columnPosition) => {
    let widestTextPx = measureTextWidth(columnNames[columnPosition], HEADER_FONT) + HEADER_EXTRA_PX - CELL_PADDING_PX
    for (let rowId = firstRowId; rowId < lastMeasuredRowId; rowId++) {
      widestTextPx = Math.max(widestTextPx, measureTextWidth(getOriginalText(rowId, columnId), CELL_FONT) * TEXT_WIDTH_MARGIN)
    }
    return Math.min(COLUMN_MAX_WIDTH_PX, Math.max(COLUMN_MIN_WIDTH_PX, Math.ceil(widestTextPx + CELL_PADDING_PX)))
  })
}

type VisibleRowIdsOptions = {
  rowIds: number[]
  columnIds: number[]
  searchText: string
  sort: SortSetting
  // The text a cell shows. Called only when the search or sort changes, so pass a reader of the edits as they are then.
  readText: (rowId: number, columnId: number) => string
  // Rows that stay in view while searching (rows the visitor just added), so a new row never disappears as it is created.
  isAlwaysShown?: (rowId: number) => boolean
  // Changes when the data behind `readText` is replaced (a new parse), so the lists are rebuilt.
  dataKey: unknown
}

// Rows are never copied: search and sort work on lists of row ids. They read the edits as they were when the search or
// sort last changed, so a row does not jump away from under the cursor while it is being edited.
export function useVisibleRowIds({ rowIds, columnIds, searchText, sort, readText, isAlwaysShown, dataKey }: VisibleRowIdsOptions) {
  const sortRowIds = useMemo(() => {
    const sortLevels = toSortLevels(sort)
    if (sortLevels.length === 0) return (ids: number[]) => ids
    return (ids: number[]) =>
      ids.sort((firstRowId, secondRowId) => {
        for (const level of sortLevels) {
          const order = compareCells(readText(firstRowId, level.columnId), readText(secondRowId, level.columnId))
          if (order !== 0) return level.direction === 'asc' ? order : -order
        }
        return 0
      })
    // `readText` is a new function on every render; the lists are rebuilt only when the sort or the data changes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, dataKey])

  return useMemo(() => {
    const lowerCaseSearch = searchText.trim().toLowerCase()
    if (lowerCaseSearch === '') return sortRowIds(rowIds.slice())
    const matchingRowIds = rowIds.filter(
      (rowId) => isAlwaysShown?.(rowId) || columnIds.some((columnId) => readText(rowId, columnId).toLowerCase().includes(lowerCaseSearch)),
    )
    return sortRowIds(matchingRowIds)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, rowIds, columnIds, dataKey, sortRowIds])
}

export function SortChevron({ direction }: { direction: 'asc' | 'desc' | null }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className={`size-3 shrink-0 ${direction ? 'text-(--file-color)' : 'text-ink-soft opacity-50'}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {direction === 'asc' && <path d="M3 7.5 6 4.5l3 3" />}
      {direction === 'desc' && <path d="M3 4.5 6 7.5l3-3" />}
      {direction === null && (
        <>
          <path d="M3 5 6 2.5 9 5" />
          <path d="M3 7 6 9.5 9 7" />
        </>
      )}
    </svg>
  )
}

type CellInputProps = {
  ariaLabel: string
  draft: string
  onDraftChange: (newDraft: string) => void
  onFinish: (shouldCommit: boolean, moveAfter?: 'down' | 'right') => void
  onBlur: () => void
  // Select the whole text when the box opens (the default). A box opened by typing a character leaves it off, so the next
  // character is added to the first one instead of replacing it.
  selectOnFocus?: boolean
}

// The text box that appears inside a cell (or a column header) while it is being edited.
export function CellInput({ ariaLabel, draft, onDraftChange, onFinish, onBlur, selectOnFocus = true }: CellInputProps) {
  return (
    <input
      id="cell-editor-input"
      autoFocus
      dir="auto"
      aria-label={ariaLabel}
      value={draft}
      onFocus={(event) => {
        if (selectOnFocus) event.currentTarget.select()
      }}
      onChange={(event) => onDraftChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          onFinish(true, 'down')
        } else if (event.key === 'Tab') {
          event.preventDefault()
          onFinish(true, 'right')
        } else if (event.key === 'Escape') {
          event.preventDefault()
          onFinish(false)
        }
      }}
      onBlur={onBlur}
      className="absolute inset-0 w-full bg-paper-raised px-3 outline-none"
    />
  )
}

// A value that does not fit is cut off with an ellipsis. While the pointer is over the cell (or the cell is selected, which is
// how a tap works on a touch screen) the text grows over the neighbouring cells to show everything, wrapping onto more lines;
// a very long value stops growing (EXPANDED_MAX_*) and scrolls inside the cell. Nothing around it moves.
const EXPANDED_MAX_WIDTH_PX = 448 // = max-w-md
const EXPANDED_MAX_HEIGHT_PX = 192 // = max-h-48
const restingCellTextClassName = 'line-clamp-6 h-full w-full whitespace-pre-wrap break-words'
const expandedCellTextClassName =
  'z-[5] block h-auto max-h-48 min-h-full w-max min-w-full max-w-md overflow-auto whitespace-pre-wrap break-words leading-5'
const hoverExpandedCellTextClassName =
  'group-hover:z-[5] group-hover:h-auto group-hover:max-h-48 group-hover:min-h-full group-hover:w-max group-hover:min-w-full group-hover:max-w-md group-hover:overflow-auto group-hover:whitespace-pre-wrap group-hover:break-words group-hover:[-webkit-line-clamp:unset] group-hover:bg-paper-raised group-hover:leading-5 group-hover:outline group-hover:-outline-offset-1 group-hover:outline-rule'

const selectedCellTint = 'bg-[color-mix(in_srgb,var(--file-color)_14%,var(--paper-raised))]'

// Which way an expanded cell grows: away from the table's right and bottom edges, so it never adds scroll width or height.
type ExpandAnchor = CellPosition & { fromRight: boolean; fromBottom: boolean }

// What the format that owns the table can ask of it.
export type DataTableHandle = {
  scrollToRow: (rowPosition: number) => void
  focus: (options?: FocusOptions) => void
}

type DataTableProps = {
  // "CSV": the table is named "CSV data" for screen readers.
  label: string
  columnIds: number[]
  columnNames: string[]
  // Each column's measured width (see measureColumnWidthsPx); the table shares any spare room between the columns.
  columnWidthsPx: number[]
  rowNumberWidthPx: number
  // The rows to show, in order (after search and sort).
  rowIds: number[]
  getCellText: (rowId: number, columnId: number) => string
  // The text the row height is estimated from: the original text, so a row does not change height while it is edited.
  getOriginalText: (rowId: number, columnId: number) => string
  // Changes when the original text behind `getOriginalText` is replaced (a new file); row heights are worked out again then.
  dataKey: unknown
  isCellEdited: (rowId: number, columnId: number) => boolean
  // Rows added by the visitor show "new" instead of a row number.
  isInsertedRow?: (rowId: number) => boolean
  isFindMatch?: (cellText: string) => boolean
  // Spreadsheet formats: the other cells of a selected range are tinted, a press on a cell starts (or with Shift extends) a
  // range, dragging over cells extends it, and a click on a row number selects the row. Formats without ranges leave these out.
  isCellInSelection?: (rowId: number, columnId: number) => boolean
  onCellMouseDown?: (position: CellPosition, event: MouseEvent<HTMLDivElement>) => void
  onCellDragOver?: (position: CellPosition) => void
  onRowHeaderClick?: (rowId: number, event: MouseEvent<HTMLDivElement>) => void
  // Colours, font and alignment for a cell (spreadsheets). The fill is not drawn on selected cells, which show the selection tint.
  getCellStyle?: (rowId: number, columnId: number) => CSSProperties | undefined
  // A merged cell: asked for every cell, answers how many columns and rows the cell stretches over when it is the top-left cell of
  // a merge (the cells it covers are drawn underneath it). Rows are counted in the order shown.
  getCellSpan?: (rowId: number, columnId: number) => { rowSpan: number; columnSpan: number } | null
  // The text of a row's number cell; by default the row id plus one (or "new" for an inserted row).
  getRowLabel?: (rowId: number) => string
  selectedCell: CellPosition | null
  sort: SortSetting
  onCycleSort: (columnId: number) => void
  isEditable: boolean
  showColumnLetters?: boolean
  // When set, a column's name is a button (the column menu); otherwise it is plain text.
  onColumnNameClick?: (columnId: number, nameButton: HTMLElement) => void
  openMenuColumnId?: number | null
  renderHeaderExtras?: (columnId: number, columnName: string) => ReactNode
  // The text box for the cell being edited, or null when this cell is not being edited in place.
  renderCellEditor?: (rowId: number, columnId: number, columnName: string) => ReactNode
  onCellClick: (position: CellPosition) => void
  onCellDoubleClick: (position: CellPosition) => void
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
  // Shown under the header when there are no rows.
  emptyMessage: string | null
  tableRef: RefObject<DataTableHandle | null>
  // Frozen panes (Excel): the first rows of `rowIds` stay under the header and the first columns stay at the start while scrolling.
  pinnedRowCount?: number
  frozenColumnCount?: number
  // A column's letter when columns are hidden from view (so D stays D after C is hidden); by default its position.
  getColumnLetter?: (columnId: number) => string
  // Hidden rows and columns drawn on request are hatched; a header next to lines that are not drawn gets a double edge.
  isHiddenLine?: (kind: 'row' | 'column', id: number) => boolean
  hasHiddenLineBefore?: (kind: 'row' | 'column', id: number) => boolean
  // A cell's note (Excel comment): a red corner, and the text on hover.
  getCellNote?: (rowId: number, columnId: number) => string | null
  // A filter box under each column name.
  filterRow?: { getText: (columnId: number) => string; onChange: (columnId: number, text: string) => void; onBlur: (columnId: number) => void } | null
  // Put before every id, when the table shares a page with another grid (the CSV viewer's SQL results).
  idPrefix?: string
}

const FILTER_ROW_HEIGHT_PX = window.matchMedia('(pointer: coarse)').matches ? 48 : 30

export default function DataTable({
  label,
  columnIds,
  columnNames,
  columnWidthsPx,
  rowNumberWidthPx,
  rowIds,
  getCellText,
  getOriginalText,
  dataKey,
  isCellEdited,
  isInsertedRow,
  isFindMatch,
  isCellInSelection,
  getCellSpan,
  getCellStyle,
  onCellMouseDown,
  onCellDragOver,
  onRowHeaderClick,
  getRowLabel,
  selectedCell,
  sort,
  onCycleSort,
  isEditable,
  showColumnLetters = true,
  onColumnNameClick,
  openMenuColumnId = null,
  renderHeaderExtras,
  renderCellEditor,
  onCellClick,
  onCellDoubleClick,
  onKeyDown,
  emptyMessage,
  tableRef,
  idPrefix = '',
  pinnedRowCount = 0,
  frozenColumnCount = 0,
  getColumnLetter,
  isHiddenLine,
  hasHiddenLineBefore,
  getCellNote,
  filterRow = null,
}: DataTableProps) {
  const { locale, t } = useT()
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  // A row's height depends only on its original text and the column widths, so it is worked out once per row (measuring text is
  // slow) and kept while searching, sorting and editing change which rows are shown.
  const rowHeightCacheRef = useRef<{ dataKey: unknown; columnIds: number[]; widthsPx: number[]; heightsByRowId: Map<number, number> } | null>(null)
  const [gridWidthPx, setGridWidthPx] = useState(0)
  const [expandAnchor, setExpandAnchor] = useState<ExpandAnchor | null>(null)

  // Columns share any spare room equally (they grow to fill the window), so their real width can exceed the measured one.
  const shownColumnWidthsPx = useMemo(() => {
    const spareWidthPx = gridWidthPx - rowNumberWidthPx - columnWidthsPx.reduce((totalWidthPx, columnWidthPx) => totalWidthPx + columnWidthPx, 0)
    const extraWidthPerColumnPx = columnWidthsPx.length > 0 ? Math.max(0, spareWidthPx) / columnWidthsPx.length : 0
    return columnWidthsPx.map((columnWidthPx) => columnWidthPx + extraWidthPerColumnPx)
  }, [columnWidthsPx, gridWidthPx, rowNumberWidthPx])
  const tableMinWidthPx = rowNumberWidthPx + columnWidthsPx.reduce((totalWidthPx, columnWidthPx) => totalWidthPx + columnWidthPx, 0)

  // The rows drawn under the header (frozen panes) and the rows that scroll.
  const pinnedRowIds = rowIds.slice(0, pinnedRowCount)
  const bodyRowIds = pinnedRowCount > 0 ? rowIds.slice(pinnedRowCount) : rowIds
  const headerHeightPx = ROW_HEIGHT_PX + (filterRow ? FILTER_ROW_HEIGHT_PX : 0)
  // Where each frozen column sticks: after the row numbers and the frozen columns before it.
  const frozenColumnStartsPx = useMemo(() => {
    const startsPx: number[] = []
    let startPx = rowNumberWidthPx
    for (let columnPosition = 0; columnPosition < frozenColumnCount; columnPosition++) {
      startsPx.push(startPx)
      startPx += shownColumnWidthsPx[columnPosition] ?? 0
    }
    return startsPx
  }, [frozenColumnCount, rowNumberWidthPx, shownColumnWidthsPx])

  // A row's height depends only on its original text and the column widths, so it is worked out once per row (measuring text is
  // slow) and kept while searching, sorting and editing change which rows are shown.
  function measureRowHeight(rowId: number) {
    // Until the table's width is known the heights would be estimated from the wrong column widths, and then again.
    if (gridWidthPx === 0) return ROW_HEIGHT_PX
    let cache = rowHeightCacheRef.current
    if (!cache || cache.dataKey !== dataKey || cache.columnIds !== columnIds || cache.widthsPx !== shownColumnWidthsPx) {
      cache = { dataKey, columnIds, widthsPx: shownColumnWidthsPx, heightsByRowId: new Map() }
      rowHeightCacheRef.current = cache
    }
    const cachedHeight = cache.heightsByRowId.get(rowId)
    if (cachedHeight !== undefined) return cachedHeight
    let tallestCellLineCount = 1
    columnIds.forEach((columnId, columnPosition) => {
      const cellLineCount = countCellLines(getOriginalText(rowId, columnId), shownColumnWidthsPx[columnPosition])
      tallestCellLineCount = Math.max(tallestCellLineCount, cellLineCount)
    })
    const rowHeight = Math.max(ROW_HEIGHT_PX, tallestCellLineCount * CELL_LINE_HEIGHT_PX + 2 * CELL_VERTICAL_PADDING_PX)
    cache.heightsByRowId.set(rowId, rowHeight)
    return rowHeight
  }
  const pinnedRowsHeightPx = pinnedRowIds.reduce((totalHeightPx, rowId) => totalHeightPx + measureRowHeight(rowId), 0)

  // TanStack Virtual returns functions the React Compiler cannot memoize; this project does not use the compiler.
  // oxlint-disable-next-line react/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: bodyRowIds.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (bodyPosition) => measureRowHeight(bodyRowIds[bodyPosition]),
    overscan: 12,
  })

  useImperativeHandle(
    tableRef,
    () => ({
      // A pinned row is always on screen.
      scrollToRow: (rowPosition) => {
        if (rowPosition >= pinnedRowCount) rowVirtualizer.scrollToIndex(rowPosition - pinnedRowCount)
      },
      focus: (options) => scrollContainerRef.current?.focus(options),
    }),
    [rowVirtualizer, pinnedRowCount],
  )

  // The window's width decides how much spare room the columns share.
  useEffect(() => {
    const scrollContainer = scrollContainerRef.current
    if (!scrollContainer) return
    const resizeObserver = new ResizeObserver(() => setGridWidthPx(scrollContainer.clientWidth))
    resizeObserver.observe(scrollContainer)
    return () => resizeObserver.disconnect()
  }, [])

  // The row heights depend on the column widths, which can change when columns are added, deleted or renamed.
  useEffect(() => {
    rowVirtualizer.measure()
  }, [rowVirtualizer, shownColumnWidthsPx])

  function anchorCellExpansion(cellElement: HTMLElement, position: CellPosition) {
    const containerBox = scrollContainerRef.current?.getBoundingClientRect()
    if (!containerBox) return
    const cellBox = cellElement.getBoundingClientRect()
    const fromRight = cellBox.left + EXPANDED_MAX_WIDTH_PX > containerBox.right
    const fromBottom = cellBox.top + EXPANDED_MAX_HEIGHT_PX > containerBox.bottom
    setExpandAnchor((current) =>
      current?.rowId === position.rowId && current.columnId === position.columnId && current.fromRight === fromRight && current.fromBottom === fromBottom
        ? current
        : { ...position, fromRight, fromBottom },
    )
  }

  // One row: in the scrolling body (absolutely placed at `top`) or pinned under the header.
  function renderRow(rowId: number, rowPosition: number, rowHeightPx: number, top: number | null, rowKey: Key) {
    const isSelectedRow = selectedCell?.rowId === rowId
    const isNewRow = isInsertedRow?.(rowId) ?? false
    const isPinned = top === null
    return (
      <div
        key={rowKey}
        id={`${idPrefix}row-${rowId}`}
        role="row"
        aria-rowindex={rowPosition + 2}
        className={`${isPinned ? 'relative border-b-2 border-b-rule' : 'absolute inset-x-0 border-b border-rule/70'} flex bg-paper-raised ${isHiddenLine?.('row', rowId) ? 'hidden-line' : ''}`}
        style={{ top: top ?? undefined, height: rowHeightPx }}
      >
        <div
          id={`${idPrefix}row-header-${rowId}`}
          role="rowheader"
          onClick={onRowHeaderClick ? (event) => onRowHeaderClick(rowId, event) : undefined}
          className={`sticky left-0 z-10 flex shrink-0 items-center justify-end border-r border-rule px-3 text-xs tabular-nums ${
            isSelectedRow ? `${selectedCellTint} font-semibold text-(--file-color)` : 'bg-paper text-ink-soft'
          } ${isNewRow ? 'italic' : ''} ${onRowHeaderClick ? 'cursor-pointer' : ''} ${hasHiddenLineBefore?.('row', rowId) ? 'after-hidden-row' : ''}`}
          style={{ width: rowNumberWidthPx }}
        >
          {getRowLabel ? getRowLabel(rowId) : isNewRow ? t('table.newRow') : (rowId + 1).toLocaleString('en')}
        </div>
        {columnIds.map((columnId, columnPosition) => {
          const isEdited = isCellEdited(rowId, columnId)
          const isSelected = isSelectedRow && selectedCell?.columnId === columnId
          const isInRange = !isSelected && (isCellInSelection?.(rowId, columnId) ?? false)
          const cellText = getCellText(rowId, columnId)
          const cellEditor = renderCellEditor?.(rowId, columnId, columnNames[columnPosition]) ?? null
          const isMatch = isFindMatch?.(cellText) ?? false
          const span = getCellSpan?.(rowId, columnId) ?? null
          const cellStyle = getCellStyle?.(rowId, columnId)
          const shownCellStyle = isSelected || isInRange ? { ...cellStyle, backgroundColor: undefined } : cellStyle
          const note = getCellNote?.(rowId, columnId) ?? null
          const isFrozenColumn = columnPosition < frozenColumnCount
          let spanWidthPx = 0
          let spanHeightPx = 0
          if (span) {
            for (let offset = 0; offset < span.columnSpan; offset++) spanWidthPx += shownColumnWidthsPx[columnPosition + offset] ?? 0
            for (let offset = 0; offset < span.rowSpan; offset++) spanHeightPx += rowIds[rowPosition + offset] === undefined ? 0 : measureRowHeight(rowIds[rowPosition + offset])
          }
          const isExpandedHere = expandAnchor?.rowId === rowId && expandAnchor.columnId === columnId
          return (
            <div
              key={columnId}
              id={`${idPrefix}cell-${rowId}-${columnId}`}
              role="gridcell"
              aria-selected={isSelected}
              dir="auto"
              title={note ?? undefined}
              onMouseEnter={(event) => {
                anchorCellExpansion(event.currentTarget, { rowId, columnId })
                if (event.buttons === 1) onCellDragOver?.({ rowId, columnId })
              }}
              onMouseDown={onCellMouseDown ? (event) => onCellMouseDown({ rowId, columnId }, event) : undefined}
              onClick={(event) => {
                anchorCellExpansion(event.currentTarget, { rowId, columnId })
                onCellClick({ rowId, columnId })
                scrollContainerRef.current?.focus({ preventScroll: true })
              }}
              onDoubleClick={() => {
                if (isEditable) onCellDoubleClick({ rowId, columnId })
              }}
              className={`group min-w-0 ${isFrozenColumn ? `sticky z-[6] ${columnPosition === frozenColumnCount - 1 ? 'border-r-2 border-r-rule' : ''}` : 'relative'} ${span ? 'z-[3]' : ''} ${isEditable ? 'cursor-cell' : 'cursor-default'} border-r border-rule/60 tabular-nums ${
                isSelected
                  ? `z-[1] ${selectedCellTint} outline-2 -outline-offset-2 outline-(--file-color)`
                  : isInRange
                    ? selectedCellTint
                    : isMatch
                    ? 'bg-accent/15'
                    : isEdited
                      ? 'bg-edit-mark/10'
                      : isFrozenColumn
                        ? 'bg-paper-raised'
                        : ''
              } ${isHiddenLine?.('column', columnId) ? 'hidden-line' : ''}`}
              style={{ ...shownCellStyle, flex: `1 0 ${columnWidthsPx[columnPosition]}px`, lineHeight: `${CELL_LINE_HEIGHT_PX}px`, left: isFrozenColumn ? frozenColumnStartsPx[columnPosition] : undefined }}
            >
              {isEdited && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-edit-mark" />}
              {note !== null && (
                <>
                  <span aria-hidden="true" className="absolute right-0 top-0 z-[2] size-0 border-l-[7px] border-t-[7px] border-l-transparent border-t-[#d93025]" />
                  <span className="sr-only">{t('table.cellNote', { note })}</span>
                </>
              )}
              {!cellEditor && span && (
                <span
                  dir="auto"
                  style={{ backgroundColor: shownCellStyle?.backgroundColor, textDecoration: cellStyle?.textDecoration, width: spanWidthPx, height: spanHeightPx, paddingBlock: CELL_VERTICAL_PADDING_PX }}
                  className={`absolute left-0 top-0 overflow-hidden whitespace-pre-wrap break-words border-b border-r border-rule/60 px-3 ${
                    isSelected ? `${selectedCellTint} outline-2 -outline-offset-2 outline-(--file-color)` : isInRange ? selectedCellTint : 'bg-paper-raised'
                  }`}
                >
                  {cellText}
                </span>
              )}
              {cellEditor ?? (span ? null : (
                <span
                  dir="auto"
                  style={{ paddingBlock: CELL_VERTICAL_PADDING_PX, textDecoration: cellStyle?.textDecoration }}
                  className={`absolute px-3 ${isExpandedHere && expandAnchor.fromRight ? 'right-0' : 'left-0'} ${
                    isExpandedHere && expandAnchor.fromBottom ? 'bottom-0' : 'top-0'
                  } ${isSelected ? `${expandedCellTextClassName} ${selectedCellTint}` : `${restingCellTextClassName} ${hoverExpandedCellTextClassName}`}`}
                >
                  {cellText}
                </span>
              ))}
              {isEdited && <span className="sr-only">{t('table.edited')}</span>}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      id={`${idPrefix}data-table`}
      dir="ltr"
      ref={scrollContainerRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={t('table.labelScrollable', { label })}
      className="min-h-0 flex-1 overflow-auto outline-none"
      style={{ scrollPaddingTop: headerHeightPx + pinnedRowsHeightPx, scrollPaddingLeft: frozenColumnCount > 0 ? frozenColumnStartsPx[frozenColumnCount - 1] + (shownColumnWidthsPx[frozenColumnCount - 1] ?? 0) : rowNumberWidthPx }}
    >
      <div
        id={`${idPrefix}data-grid`}
        role="grid"
        aria-label={t('table.label', { label })}
        aria-rowcount={rowIds.length + 1}
        aria-colcount={columnIds.length + 1}
        style={{ minWidth: tableMinWidthPx }}
      >
        <div className="sticky top-0 z-20">
          <div id={`${idPrefix}data-grid-header`} role="row" aria-rowindex={1} className="flex overflow-x-clip border-b-2 border-(--file-color) bg-paper">
            <div
              role="columnheader"
              className="sticky left-0 z-10 flex shrink-0 items-start justify-end border-r border-rule bg-paper px-3 text-xs text-ink-soft"
              style={{ width: rowNumberWidthPx, height: headerHeightPx, paddingTop: (ROW_HEIGHT_PX - 16) / 2 }}
            >
              <span aria-hidden="true">#</span>
              <span className="sr-only">{t('table.rowNumber')}</span>
            </div>
            {columnIds.map((columnId, columnPosition) => {
              const columnName = columnNames[columnPosition]
              const columnDirection = toSortLevels(sort).find((level) => level.columnId === columnId)?.direction ?? null
              const isSelectedColumn = selectedCell?.columnId === columnId
              const isFrozenColumn = columnPosition < frozenColumnCount
              return (
                <div
                  key={columnId}
                  id={`${idPrefix}column-header-${columnId}`}
                  role="columnheader"
                  aria-sort={columnDirection === 'asc' ? 'ascending' : columnDirection === 'desc' ? 'descending' : 'none'}
                  className={`group min-w-0 border-r border-rule/60 ${isFrozenColumn ? `sticky z-[6] bg-paper ${columnPosition === frozenColumnCount - 1 ? 'border-r-2 border-r-rule' : ''}` : 'relative'} ${isSelectedColumn ? selectedCellTint : ''} ${isHiddenLine?.('column', columnId) ? 'hidden-line' : ''} ${hasHiddenLineBefore?.('column', columnId) ? 'after-hidden-column' : ''}`}
                  style={{ flex: `1 0 ${columnWidthsPx[columnPosition]}px`, height: headerHeightPx, left: isFrozenColumn ? frozenColumnStartsPx[columnPosition] : undefined }}
                >
                  {/* The name is cut off to fit the column. While the pointer is over the header (or it has focus) this strip grows to
                      show the whole name, over the neighbouring headers, and shrinks back when the pointer leaves. */}
                  <div
                    className={`absolute top-0 ${columnPosition === columnIds.length - 1 ? 'right-0' : 'left-0'} flex w-full items-center gap-1.5 px-2 group-focus-within:z-10 group-focus-within:w-max group-focus-within:max-w-96 group-focus-within:min-w-full group-focus-within:bg-paper-raised group-hover:z-10 group-hover:w-max group-hover:max-w-96 group-hover:min-w-full group-hover:bg-paper-raised group-hover:outline group-hover:-outline-offset-1 group-hover:outline-rule`}
                    style={{ height: ROW_HEIGHT_PX }}
                  >
                    {showColumnLetters && (
                      <span aria-hidden="true" className="font-mono text-[10px] font-normal text-ink-soft">
                        {getColumnLetter ? getColumnLetter(columnId) : columnLabel(columnPosition)}
                      </span>
                    )}
                    {onColumnNameClick ? (
                      <button
                        id={`${idPrefix}column-menu-button-${columnId}`}
                        type="button"
                        dir="auto"
                        aria-haspopup="menu"
                        aria-expanded={openMenuColumnId === columnId}
                        title={t('table.columnActions', { name: isolateText(columnName) })}
                        onClick={(event) => onColumnNameClick(columnId, event.currentTarget)}
                        className="min-w-0 flex-1 cursor-pointer truncate text-start text-xs font-semibold hover:underline"
                      >
                        {columnName}
                      </button>
                    ) : (
                      <span dir="auto" className="min-w-0 flex-1 truncate text-xs font-semibold">
                        {columnName}
                      </span>
                    )}
                    <button
                      id={`${idPrefix}sort-column-${columnId}`}
                      type="button"
                      onClick={() => onCycleSort(columnId)}
                      aria-label={t('table.sortBy', { name: isolateText(columnName) })}
                      title={t('table.sortBy', { name: isolateText(columnName) })}
                      className="grid size-5 pointer-coarse:size-9 shrink-0 cursor-pointer place-items-center rounded-full transition-colors duration-200 hover:bg-paper-raised"
                    >
                      <SortChevron direction={columnDirection} />
                    </button>
                  </div>
                  {filterRow && (
                    <input
                      id={`${idPrefix}filter-row-input-${columnId}`}
                      type="text"
                      // Empty, the field follows the page's language so the hint reads right; typed text follows its own letters.
                      dir={filterRow.getText(columnId) === '' && locale === 'ar' ? 'rtl' : 'auto'}
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={t('table.filterColumn', { name: isolateText(columnName) })}
                      placeholder={t('table.filterPlaceholder')}
                      value={filterRow.getText(columnId)}
                      onChange={(event) => filterRow.onChange(columnId, event.target.value)}
                      onBlur={() => filterRow.onBlur(columnId)}
                      onKeyDown={(event) => event.stopPropagation()}
                      className="filter-row-input absolute inset-x-1 bottom-1"
                      style={{ height: FILTER_ROW_HEIGHT_PX - 6 }}
                    />
                  )}
                  {renderHeaderExtras?.(columnId, columnName)}
                </div>
              )
            })}
          </div>
          {pinnedRowIds.map((rowId, rowPosition) => renderRow(rowId, rowPosition, measureRowHeight(rowId), null, `pinned-${rowId}`))}
        </div>

        <div id={`${idPrefix}data-grid-body`} role="rowgroup" className="relative" style={{ height: rowVirtualizer.getTotalSize() }}>
          {rowVirtualizer.getVirtualItems().map((virtualRow) => renderRow(bodyRowIds[virtualRow.index], virtualRow.index + pinnedRowCount, virtualRow.size, virtualRow.start, virtualRow.key))}
        </div>
      </div>
      {rowIds.length === 0 && emptyMessage && <p dir={locale === 'ar' ? 'rtl' : 'ltr'} className="p-6 text-start text-ink-soft">{emptyMessage}</p>}
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react'
import MenuBar from '../../components/MenuBar'
import type { MenuDefinition } from '../../components/MenuBar'
import { FatalFileError, Notice, useToast } from '../../components/Messages'
import ModalDialog from '../../components/ModalDialog'
import NextSteps from '../../components/NextSteps'
import { localizePath, useT } from '../../i18n'
import { formatFileSize } from '../../useFileIntake'
import { downloadTextFile } from '../registry'
import type { FormatViewerProps } from '../registry'
import { DropOverlay, Icon, SheetIconSprite, Sidebar, Toolbar, ToolbarButton, ToolbarSeparator, TopBar, useIsNarrowScreen, useThemeToggle } from '../sheet/SheetChrome'
import { documentCssSheet, insertDocumentHtml } from '../word/wordDocument'
import { ListenPanel, NavigationPanel, SearchPanel, listTextBlocks } from '../word/WordPanels'
import { EpubReadError, chapterScopedCss, chapterTopId, closeEpubBook, readEpubBook } from './epubBook'
import type { EpubBook } from './epubBook'
import { COLOR_LABELS, EpubDetailsPanel, EpubNotesPanel, HIGHLIGHT_COLORS } from './EpubPanels'
import type { BookBookmark, BookHighlight, HighlightColor } from './EpubPanels'
import '../sheet/sheetChrome.css'
import '../word/wordViewer.css'
import './epubViewer.css'
import { ViewerAiButtons } from '../../tools/ai/onDeviceAi'

type EpubPanelTab = 'contents' | 'search' | 'notes' | 'listen' | 'details'
type ReadingTheme = 'light' | 'sepia' | 'dark'
type ReaderSettings = {
  layout: 'scroll' | 'pages'
  textSize: number
  font: 'book' | 'serif' | 'sans'
  lineSpacing: 'book' | 'normal' | 'relaxed' | 'loose'
  margins: 'narrow' | 'normal' | 'wide'
  theme: ReadingTheme
  highlightColor: HighlightColor
}
type StoredBook = { position: number; bookmarks: BookBookmark[]; highlights: BookHighlight[] }
type ExportKind = 'text' | 'markdown' | 'html' | 'images' | 'notes'

const TEXT_SIZES = [80, 90, 100, 115, 130, 150, 175]
const PAGE_GAP_PX = 48
// Two pages side by side from this width of the reading area.
const TWO_PAGE_MIN_WIDTH_PX = 900
const WORDS_PER_MINUTE = 230
const SWIPE_MIN_PX = 50
const DEFAULT_SETTINGS: ReaderSettings = { layout: 'scroll', textSize: 100, font: 'book', lineSpacing: 'book', margins: 'normal', theme: 'light', highlightColor: 'yellow' }
const EMPTY_STORED_BOOK: StoredBook = { position: 0, bookmarks: [], highlights: [] }
const SETTINGS_STORAGE_KEY = 'openanydoc-epub-settings'
// A book's place, bookmarks and highlights are kept under a hash of its bytes, in this browser only.
const bookStorageKey = (fingerprint: string) => `openanydoc-epub-book-${fingerprint}`
const NOTE_SELECTOR = 'aside, [epub\\:type~="footnote"], [epub\\:type~="endnote"], [epub\\:type~="rearnote"], [epub\\:type~="note"], [role="doc-footnote"], [role="doc-endnote"]'

// Browser storage can be missing or refuse (a private window, blocked site data): the reader then just forgets on close.
function readStorage<T extends object>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key)
    return stored ? { ...fallback, ...JSON.parse(stored) } : fallback
  } catch {
    return fallback
  }
}
function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Not kept; nothing else depends on it.
  }
}

// The number of characters from the start of a paragraph to a point in it (the same count as readBlockText's text).
function offsetInBlock(block: HTMLElement, node: Node, offset: number) {
  const range = new Range()
  range.setStart(block, 0)
  range.setEnd(node, offset)
  return range.toString().length
}

// A point in a paragraph, from its character count.
function pointInBlock(block: HTMLElement, characterOffset: number) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let passed = 0
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (passed + node.length >= characterOffset) return { node, offset: characterOffset - passed }
    passed += node.length
  }
  return { node: block, offset: block.childNodes.length }
}

function rangeOfHighlight(blocks: HTMLElement[], highlight: BookHighlight) {
  const startBlock = blocks[highlight.startBlock]
  const endBlock = blocks[highlight.endBlock]
  if (!startBlock || !endBlock) return null
  const start = pointInBlock(startBlock, highlight.startOffset)
  const end = pointInBlock(endBlock, highlight.endOffset)
  const range = new Range()
  try {
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
  } catch {
    return null
  }
  return range
}

const toBase64 = (bytes: Uint8Array) => {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}
const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, '')

// Reads an ePub as a book: contents, scrolling or page by page (two pages side by side on a wide screen), text size, font,
// spacing, margins and page colours, search, read aloud, bookmarks, highlights and notes kept in this browser, the place you
// stopped, and exports. View only.
export default function EpubViewer({ openedFile, onOpenAnotherFile, onClose, onOpenInTool }: FormatViewerProps) {
  const { locale, t } = useT()
  const { showToast } = useToast()
  const [isDark, toggleTheme] = useThemeToggle()
  const isNarrow = useIsNarrowScreen()
  const fileName = openedFile.file.name
  const [renderState, setRenderState] = useState<'loading' | 'ready' | 'failed' | 'drm'>('loading')
  const [book, setBook] = useState<EpubBook | null>(null)
  const [fingerprint, setFingerprint] = useState('')
  const [blocks, setBlocks] = useState<HTMLElement[]>([])
  // Words before each paragraph, for the time left.
  const [wordsBefore, setWordsBefore] = useState<number[]>([])
  const [isVerticalBook, setIsVerticalBook] = useState(false)
  const [settings, setSettings] = useState<ReaderSettings>(() => readStorage(SETTINGS_STORAGE_KEY, DEFAULT_SETTINGS))
  const [bookmarks, setBookmarks] = useState<BookBookmark[]>([])
  const [highlights, setHighlights] = useState<BookHighlight[]>([])
  const [panelTab, setPanelTab] = useState<EpubPanelTab | null>(null)
  const [searchFocusRequest, setSearchFocusRequest] = useState(0)
  const [pageMetrics, setPageMetrics] = useState<{ height: number; columns: number } | null>(null)
  const [reading, setReading] = useState({ blockIndex: 0, fraction: 0, page: 0, pageCount: 1 })
  const [hasSelection, setHasSelection] = useState(false)
  const [openDialog, setOpenDialog] = useState<'display' | 'go-to' | 'image' | 'footnote' | null>(null)
  const [goToPercentText, setGoToPercentText] = useState('50')
  const [zoomedImage, setZoomedImage] = useState<{ src: string; alt: string } | null>(null)
  const [footnote, setFootnote] = useState<HTMLElement | null>(null)
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [exportingKind, setExportingKind] = useState<ExportKind | null>(null)
  const workbenchRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLElement>(null)
  const bookRef = useRef<HTMLDivElement>(null)
  // The paragraph at the top of the view, kept across a change of layout or text size.
  const positionRef = useRef(0)
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null)
  const isReady = renderState === 'ready'
  const isRightToLeftBook = book?.direction === 'rtl'
  const layout = isVerticalBook ? 'scroll' : settings.layout
  const isPaged = isReady && layout === 'pages'
  const canHighlight = typeof CSS !== 'undefined' && 'highlights' in CSS
  const changeSettings = (changes: Partial<ReaderSettings>) => setSettings((current) => ({ ...current, ...changes }))

  useEffect(() => writeStorage(SETTINGS_STORAGE_KEY, settings), [settings])

  // Reads the book and puts every chapter on the page, with the book's CSS scoped to its chapters.
  useEffect(() => {
    const bookElement = bookRef.current
    if (!bookElement) return
    let openedBook: EpubBook | null = null
    let adoptedSheet: CSSStyleSheet | null = null
    let isCancelled = false
    setRenderState('loading')
    setBook(null)
    setIsVerticalBook(false)
    async function openBook() {
      const bytes = new Uint8Array(openedFile.contents)
      const digest = crypto.subtle.digest('SHA-256', bytes)
      openedBook = readEpubBook(bytes)
      insertDocumentHtml(bookElement!, openedBook.chapters.map((chapter) => chapter.html).join(''))
      // Links between chapters stay in this tab (insertDocumentHtml opens every link in a new one).
      for (const link of Array.from(bookElement!.querySelectorAll('a[data-book-link]'))) {
        link.removeAttribute('target')
        link.removeAttribute('rel')
      }
      try {
        adoptedSheet = documentCssSheet(chapterScopedCss(openedBook.cssText), '.epub-chapter')
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, adoptedSheet]
      } catch {
        // The book's CSS could not be read; the book shows with the reader's own styles.
      }
      const fingerprintText = Array.from(new Uint8Array(await digest).slice(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('')
      if (isCancelled) return
      const stored = readStorage(bookStorageKey(fingerprintText), EMPTY_STORED_BOOK)
      const textBlocks = listTextBlocks(bookElement!)
      let wordCount = 0
      setWordsBefore(
        textBlocks.map((block) => {
          const before = wordCount
          wordCount += (block.textContent?.match(/\S+/g) ?? []).length
          return before
        }).concat(wordCount),
      )
      positionRef.current = Math.min(stored.position, Math.max(0, textBlocks.length - 1))
      setBlocks(textBlocks)
      setBookmarks(stored.bookmarks)
      setHighlights(stored.highlights)
      setFingerprint(fingerprintText)
      setIsVerticalBook(Array.from(bookElement!.querySelectorAll('.epub-chapter'), (chapter) => getComputedStyle(chapter).writingMode).some((mode) => mode.startsWith('vertical')))
      setBook(openedBook)
      setRenderState('ready')
    }
    openBook().catch((error: unknown) => {
      if (!isCancelled) setRenderState(error instanceof EpubReadError && error.reason === 'drm' ? 'drm' : 'failed')
    })
    return () => {
      isCancelled = true
      if (adoptedSheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== adoptedSheet)
      if (openedBook) closeEpubBook(openedBook)
      bookElement.replaceChildren()
      setBlocks([])
    }
  }, [openedFile.contents])

  useEffect(() => {
    if (fingerprint) writeStorage(bookStorageKey(fingerprint), { ...readStorage(bookStorageKey(fingerprint), EMPTY_STORED_BOOK), bookmarks, highlights })
  }, [fingerprint, bookmarks, highlights])

  // Page by page: the book is laid out in columns as tall as the reading area, one or two to a screen.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!isPaged || !canvas) {
      // oxlint-disable-next-line react/set-state-in-effect
      setPageMetrics(null)
      return
    }
    const measure = () => {
      const canvasStyle = getComputedStyle(canvas)
      const width = canvas.clientWidth - parseFloat(canvasStyle.paddingInlineStart) - parseFloat(canvasStyle.paddingInlineEnd)
      const height = canvas.clientHeight - parseFloat(canvasStyle.paddingTop) - parseFloat(canvasStyle.paddingBottom)
      setPageMetrics((current) => {
        const columns = width >= TWO_PAGE_MIN_WIDTH_PX ? 2 : 1
        return current?.height === Math.floor(height) && current.columns === columns ? current : { height: Math.floor(height), columns }
      })
    }
    const resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(canvas)
    return () => resizeObserver.disconnect()
  }, [isPaged])

  const pageStep = () => (bookRef.current?.clientWidth ?? 0) + PAGE_GAP_PX
  const countPages = () => Math.max(1, Math.ceil(((bookRef.current?.scrollWidth ?? 0) + PAGE_GAP_PX) / Math.max(1, pageStep()) - 0.01))
  function pageOfBox(box: DOMRect) {
    const bookElement = bookRef.current!
    const bookBox = bookElement.getBoundingClientRect()
    const offset = isRightToLeftBook ? bookBox.right - box.right + Math.abs(bookElement.scrollLeft) : box.left - bookBox.left + bookElement.scrollLeft
    return Math.max(0, Math.floor((offset + 1) / pageStep()))
  }
  function scrollToPage(page: number) {
    const bookElement = bookRef.current
    if (!bookElement) return
    const shownPage = Math.min(Math.max(0, page), countPages() - 1)
    bookElement.scrollTo({ left: (isRightToLeftBook ? -1 : 1) * shownPage * pageStep() })
  }
  function jumpToElement(element: Element | null) {
    if (!element) return
    if (isPaged) scrollToPage(pageOfBox(element.getBoundingClientRect()))
    else element.scrollIntoView({ block: 'start' })
  }
  // The first paragraph is the start of the book: the view goes to the very top, above the first chapter's margin.
  function jumpToBlock(blockIndex: number) {
    if (blockIndex > 0) jumpToElement(blocks[blockIndex] ?? null)
    else if (isPaged) scrollToPage(0)
    else canvasRef.current?.scrollTo({ top: 0 })
  }
  function jumpToId(elementId: string) {
    const element = document.getElementById(elementId)
    jumpToElement(element)
    element?.classList.add('is-jump-target')
    setTimeout(() => element?.classList.remove('is-jump-target'), 1600)
  }
  // Forward is the book's reading direction: in a right-to-left book the next page is to the left.
  function turnPage(direction: 1 | -1) {
    const canvas = canvasRef.current
    if (!canvas || !isReady) return
    if (!isPaged) {
      canvas.scrollBy({ top: direction * (canvas.clientHeight - 48), behavior: 'smooth' })
      return
    }
    scrollToPage(Math.round(Math.abs(bookRef.current?.scrollLeft ?? 0) / pageStep()) + direction)
  }

  // Where the reader is: the first paragraph in view, how far through the book, the page.
  function readPosition() {
    const canvas = canvasRef.current
    const bookElement = bookRef.current
    if (!canvas || !bookElement || blocks.length === 0) return
    const viewBox = (isPaged ? bookElement : canvas).getBoundingClientRect()
    let blockIndex = blocks.findIndex((block) => {
      const box = block.getBoundingClientRect()
      if (box.width === 0 && box.height === 0) return false
      return isPaged ? box.right > viewBox.left + 1 && box.left < viewBox.right - 1 : box.bottom > viewBox.top + 1
    })
    if (blockIndex < 0) blockIndex = blocks.length - 1
    const pageCount = isPaged ? countPages() : 1
    const page = isPaged ? Math.round(Math.abs(bookElement.scrollLeft) / pageStep()) : 0
    const fraction = isPaged ? (pageCount > 1 ? page / (pageCount - 1) : 1) : canvas.scrollHeight - canvas.clientHeight > 0 ? canvas.scrollTop / (canvas.scrollHeight - canvas.clientHeight) : 1
    positionRef.current = blockIndex
    setReading({ blockIndex, fraction, page, pageCount })
    if (fingerprint) writeStorage(bookStorageKey(fingerprint), { ...readStorage(bookStorageKey(fingerprint), EMPTY_STORED_BOOK), position: blockIndex })
  }

  // After the book is laid out again (opened, another layout, text size, font, spacing or margins), the same paragraph is shown.
  const layoutKey = `${layout}|${settings.textSize}|${settings.font}|${settings.lineSpacing}|${settings.margins}|${pageMetrics?.height}|${pageMetrics?.columns}`
  useLayoutEffect(() => {
    if (!isReady || (isPaged && !pageMetrics)) return
    jumpToBlock(positionRef.current)
    readPosition()
    // jumpToBlock and readPosition are new functions on every render; this follows the layout only.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, layoutKey])

  // Reading position as the reader scrolls or turns pages. Page by page, a jump made by search or read aloud (scrollIntoView) can
  // stop between pages; it is moved to the page that holds what it jumped to.
  useEffect(() => {
    const canvas = canvasRef.current
    const bookElement = bookRef.current
    if (!isReady || !canvas || !bookElement) return
    const scroller = isPaged ? bookElement : canvas
    let timer = 0
    const onScroll = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(readPosition, 200)
    }
    const alignToPage = () => {
      const offset = Math.abs(bookElement.scrollLeft)
      if (Math.abs(offset - Math.round(offset / pageStep()) * pageStep()) < 2) return
      const searchMatch = canHighlight ? (Array.from(CSS.highlights.get('word-search-current')?.values() ?? [])[0] as Range | undefined) : undefined
      const focusBox = (bookElement.querySelector('.is-read-aloud') ?? searchMatch)?.getBoundingClientRect()
      scrollToPage(focusBox ? pageOfBox(focusBox) : Math.round(offset / pageStep()))
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    if (isPaged) bookElement.addEventListener('scrollend', alignToPage)
    return () => {
      window.clearTimeout(timer)
      scroller.removeEventListener('scroll', onScroll)
      bookElement.removeEventListener('scrollend', alignToPage)
    }
    // readPosition, pageOfBox and scrollToPage read the latest state through the dependencies below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isPaged, blocks, fingerprint, pageMetrics])

  // Keys: arrows, Page Up/Down and Space turn pages; Ctrl/⌘+F opens the search in the book.
  useEffect(() => {
    if (!isReady) return
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setPanelTab('search')
        setSearchFocusRequest((request) => request + 1)
        return
      }
      const target = event.target as HTMLElement
      if (event.ctrlKey || event.metaKey || event.altKey || target.closest('input, textarea, select, button, [contenteditable], dialog') || document.querySelector('dialog[open]')) return
      const isRightToLeftPages = isRightToLeftBook && isPaged
      const direction = { ArrowRight: isRightToLeftPages ? -1 : 1, ArrowLeft: isRightToLeftPages ? 1 : -1, PageDown: 1, PageUp: -1, ' ': event.shiftKey ? -1 : 1 }[event.key] as 1 | -1 | undefined
      if (!direction || (!isPaged && (event.key === 'ArrowRight' || event.key === 'ArrowLeft'))) return
      event.preventDefault()
      turnPage(direction)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // turnPage is a new function on every render; it reads the state listed here.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isPaged, isRightToLeftBook, pageMetrics])

  useEffect(() => {
    const onSelectionChange = () => {
      const selection = window.getSelection()
      setHasSelection(Boolean(selection && !selection.isCollapsed && bookRef.current?.contains(selection.anchorNode)))
    }
    document.addEventListener('selectionchange', onSelectionChange)
    const onFullScreenChange = () => setIsFullScreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', onFullScreenChange)
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('fullscreenchange', onFullScreenChange)
    }
  }, [])

  // Highlights are drawn with the CSS Custom Highlight API, one highlight per colour; the book's DOM is not changed.
  useEffect(() => {
    if (!isReady || !canHighlight) return
    for (const color of HIGHLIGHT_COLORS) {
      const ranges = highlights.filter((highlight) => highlight.color === color).flatMap((highlight) => rangeOfHighlight(blocks, highlight) ?? [])
      CSS.highlights.set(`epub-highlight-${color}`, new Highlight(...ranges))
    }
    return () => HIGHLIGHT_COLORS.forEach((color) => CSS.highlights.delete(`epub-highlight-${color}`))
  }, [isReady, canHighlight, highlights, blocks])

  function addHighlight() {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
    const range = selection.getRangeAt(0)
    const touched = blocks.flatMap((block, index) => (range.intersectsNode(block) ? [index] : []))
    if (touched.length === 0) return
    const [startBlock, endBlock] = [touched[0], touched[touched.length - 1]]
    const startOffset = blocks[startBlock].contains(range.startContainer) ? offsetInBlock(blocks[startBlock], range.startContainer, range.startOffset) : 0
    const endOffset = blocks[endBlock].contains(range.endContainer) ? offsetInBlock(blocks[endBlock], range.endContainer, range.endOffset) : (blocks[endBlock].textContent ?? '').length
    const highlight: BookHighlight = { id: crypto.randomUUID(), startBlock, startOffset, endBlock, endOffset, color: settings.highlightColor, note: '', text: range.toString().replace(/\s+/g, ' ').trim().slice(0, 400) }
    setHighlights((current) => [...current, highlight].sort((first, second) => first.startBlock - second.startBlock || first.startOffset - second.startOffset))
    selection.removeAllRanges()
    showToast({ message: t('epub.highlightAdded'), kind: 'success' })
  }

  const currentBookmark = bookmarks.find((bookmark) => bookmark.blockIndex === reading.blockIndex)
  function toggleBookmark() {
    if (currentBookmark) {
      setBookmarks((current) => current.filter((bookmark) => bookmark !== currentBookmark))
      return
    }
    const text = (blocks[reading.blockIndex]?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
    setBookmarks((current) => [...current, { id: crypto.randomUUID(), blockIndex: reading.blockIndex, text: text || t('epub.notes.untitledBookmark') }].sort((first, second) => first.blockIndex - second.blockIndex))
  }

  // A click in the book: a link inside the book (a footnote opens in a small window), a picture (shown full size), or, page by
  // page, the outer fifth of the page (the previous or next page).
  function onBookClick(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement
    const bookLink = target.closest<HTMLAnchorElement>('a[data-book-link]')
    if (bookLink) {
      event.preventDefault()
      const linkTarget = document.getElementById(bookLink.dataset.bookLink ?? '')
      if (!linkTarget) return
      const isNoteReference = /\bnoteref\b/.test(bookLink.getAttribute('epub:type') ?? '') || bookLink.getAttribute('role') === 'doc-noteref'
      const note = linkTarget.closest<HTMLElement>(NOTE_SELECTOR) ?? (isNoteReference ? linkTarget : null)
      if (note) {
        const noteCopy = note.cloneNode(true) as HTMLElement
        for (const element of [noteCopy, ...Array.from(noteCopy.querySelectorAll('[id]'))]) element.removeAttribute('id')
        setFootnote(noteCopy)
        setOpenDialog('footnote')
      } else jumpToId(linkTarget.id)
      return
    }
    if (target instanceof HTMLImageElement && target.src) {
      setZoomedImage({ src: target.src, alt: target.alt })
      setOpenDialog('image')
      return
    }
    if (!isPaged || target.closest('a') || !window.getSelection()?.isCollapsed) return
    const bookBox = event.currentTarget.getBoundingClientRect()
    const place = (event.clientX - bookBox.left) / bookBox.width
    const isLeftEdge = place < 0.2
    if (!isLeftEdge && place <= 0.8) return
    turnPage(isLeftEdge === isRightToLeftBook ? 1 : -1)
  }

  async function exportAs(kind: ExportKind) {
    if (!book || !bookRef.current) return
    setExportingKind(kind)
    const name = baseName(fileName)
    try {
      if (kind === 'text') {
        const text = blocks.map((block) => (block.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n')
        downloadTextFile(`${name}.txt`, text + '\n', 'text/plain;charset=utf-8')
      } else if (kind === 'markdown') {
        const { readEpubAsMarkdown } = await import('../../tools/ai/AiReadyTools')
        downloadTextFile(`${name}.md`, await readEpubAsMarkdown(openedFile.file), 'text/markdown;charset=utf-8')
      } else if (kind === 'images') {
        const { zipSync } = await import('fflate')
        const usedNames = new Set<string>()
        const pictures: Record<string, Uint8Array> = {}
        for (const image of book.images) {
          let pictureName = image.path.split('/').pop() ?? 'image'
          while (usedNames.has(pictureName)) pictureName = `${usedNames.size}-${pictureName}`
          usedNames.add(pictureName)
          pictures[pictureName] = book.files[image.path]
        }
        downloadTextFile(`${name}-images.zip`, zipSync(pictures, { level: 0 }) as BlobPart, 'application/zip')
      } else if (kind === 'html') {
        // One page with every chapter and its pictures written in (data: addresses); it has its own CSP, as it opens outside this site.
        const copy = bookRef.current.cloneNode(true) as HTMLElement
        for (const image of Array.from(copy.querySelectorAll<HTMLImageElement>('img'))) {
          const path = book.pathByBlobUrl.get(image.getAttribute('src') ?? '')
          if (path) image.setAttribute('src', `data:${book.images.find((candidate) => candidate.path === path)?.mediaType ?? 'image/png'};base64,${toBase64(book.files[path])}`)
          else image.remove()
        }
        copy.querySelectorAll('image, svg image').forEach((element) => element.remove())
        copy.querySelectorAll('[style]').forEach((element) => element.removeAttribute('style'))
        const title = (book.metadata.title || name).replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`)
        const page = `<!doctype html>\n<html lang="${book.metadata.language.replace(/[^\w-]/g, '')}" dir="${book.direction}">\n<head>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n<style>body{max-width:42rem;margin:2rem auto;padding:0 1rem;font:18px/1.65 Georgia,serif}img{max-width:100%;height:auto}section{margin-bottom:3rem}</style>\n</head>\n<body>\n${copy.innerHTML}\n</body>\n</html>\n`
        downloadTextFile(`${name}.html`, page, 'text/html;charset=utf-8')
      } else {
        const lines = [`# ${t('epub.notes.exportTitle', { title: book.metadata.title || name })}`, '', `## ${t('epub.notes.bookmarks')}`, '']
        for (const bookmark of bookmarks) lines.push(`- ${bookmark.text}`)
        lines.push('', `## ${t('epub.notes.highlights')}`, '')
        for (const highlight of highlights) {
          lines.push(`> ${highlight.text}`, '')
          if (highlight.note.trim()) lines.push(`${t('epub.notes.note')}: ${highlight.note.trim()}`, '')
        }
        downloadTextFile(`${name}-notes.md`, lines.join('\n') + '\n', 'text/markdown;charset=utf-8')
      }
    } catch (error) {
      showToast({ message: t('word.export.failed', { reason: error instanceof Error ? error.message : String(error) }), kind: 'error' })
    } finally {
      setExportingKind(null)
    }
  }

  function openPanel(tab: EpubPanelTab) {
    setPanelTab(tab)
    if (tab === 'search') setSearchFocusRequest((request) => request + 1)
  }
  const printBook = () => window.print()
  const canFullScreen = typeof document !== 'undefined' && document.fullscreenEnabled
  async function toggleFullScreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await workbenchRef.current?.requestFullscreen()
    } catch {
      // Some browsers and app views do not allow full screen; the page simply stays as it is.
    }
  }
  function jumpToPercent() {
    const fraction = Math.min(100, Math.max(0, Number(goToPercentText) || 0)) / 100
    const canvas = canvasRef.current
    if (isPaged) scrollToPage(Math.round(fraction * (countPages() - 1)))
    else if (canvas) canvas.scrollTop = fraction * (canvas.scrollHeight - canvas.clientHeight)
    setOpenDialog(null)
  }

  const contentsItems = book && book.contents.length > 0 ? book.contents.map((item) => ({ id: item.targetId, level: item.level, text: item.label })) : (book?.chapters ?? []).map((chapter) => ({ id: chapterTopId(chapter.index), level: 1, text: t('epub.chapterNumber', { number: chapter.index + 1 }) }))
  // The contents entry the reader is in: the last one that starts at or before the paragraph in view.
  const blockInView = blocks[reading.blockIndex]
  const currentContentsItem = blockInView ? contentsItems.findLast((item) => {
    const element = document.getElementById(item.id)
    return element && (element === blockInView || element.contains(blockInView) || element.compareDocumentPosition(blockInView) & Node.DOCUMENT_POSITION_FOLLOWING)
  }) : undefined
  const totalWords = wordsBefore.at(-1) ?? 0
  const minutesLeft = Math.max(0, Math.ceil((totalWords - (wordsBefore[reading.blockIndex] ?? 0)) / WORDS_PER_MINUTE))
  const textSizePosition = TEXT_SIZES.indexOf(settings.textSize)

  const exportItems: { id: string; label: string; kind: ExportKind; disabledReason: string }[] = [
    { id: 'export-text', label: t('word.export.text'), kind: 'text', disabledReason: '' },
    { id: 'export-markdown', label: t('word.export.markdown'), kind: 'markdown', disabledReason: '' },
    { id: 'export-html', label: t('word.export.html'), kind: 'html', disabledReason: '' },
    { id: 'export-images', label: t('word.export.images'), kind: 'images', disabledReason: (book?.images.length ?? 0) > 0 ? '' : t('epub.export.noImages') },
    { id: 'export-notes', label: t('epub.export.notes'), kind: 'notes', disabledReason: bookmarks.length + highlights.length > 0 ? '' : t('epub.export.noNotes') },
  ]
  const menus: MenuDefinition[] = [
    {
      id: 'file',
      label: t('menu.file'),
      items: [
        { id: 'open', label: t('menu.openAnother'), icon: 'open', onSelect: onOpenAnotherFile },
        {
          id: 'export',
          label: t('word.exportAs'),
          icon: 'download',
          isDisabled: !isReady || exportingKind !== null,
          disabledReason: exportingKind ? t('word.export.working') : '',
          items: exportItems.map((item) => ({ id: item.id, label: item.label, isDisabled: item.disabledReason !== '', disabledReason: item.disabledReason, onSelect: () => exportAs(item.kind) })),
        },
        { id: 'print', label: t('word.print'), icon: 'print', isDisabled: !isReady, onSelect: printBook },
        { id: 'close', label: t('menu.close'), icon: 'x', onSelect: onClose },
      ],
    },
    {
      id: 'view',
      label: t('menu.view'),
      items: [
        { id: 'contents', label: t('epub.view.contents'), icon: 'panel', isDisabled: !isReady, onSelect: () => openPanel('contents') },
        { id: 'search', label: t('epub.view.search'), icon: 'search', hint: 'Ctrl+F', isDisabled: !isReady, onSelect: () => openPanel('search') },
        { id: 'notes', label: t('epub.view.notes'), icon: 'flag', isDisabled: !isReady, onSelect: () => openPanel('notes') },
        { id: 'read-aloud', label: t('word.view.readAloud'), icon: 'review', isDisabled: !isReady, onSelect: () => openPanel('listen') },
        { id: 'book-details', label: t('epub.view.details'), icon: 'info', isDisabled: !isReady, onSelect: () => openPanel('details') },
        'separator',
        { id: 'page-layout', label: t('epub.view.pages'), kind: 'checkbox', isChecked: layout === 'pages', isDisabled: !isReady || isVerticalBook, disabledReason: t('epub.verticalScrollOnly'), onSelect: () => changeSettings({ layout: settings.layout === 'pages' ? 'scroll' : 'pages' }) },
        { id: 'display-settings', label: t('epub.view.display'), icon: 'settings', isDisabled: !isReady, onSelect: () => setOpenDialog('display') },
        { id: 'go-to', label: t('epub.view.goTo'), icon: 'goto', isDisabled: !isReady, onSelect: () => setOpenDialog('go-to') },
        { id: 'full-screen', label: t('epub.view.fullScreen'), icon: 'fullscreen', isDisabled: !isReady || !canFullScreen, onSelect: toggleFullScreen },
      ],
    },
    {
      id: 'help',
      label: t('menu.help'),
      items: [
        { id: 'menu-link-privacy', label: t('legal.privacy'), icon: 'lock', href: localizePath(locale, '/privacy') },
        { id: 'menu-link-terms', label: t('legal.terms'), icon: 'file', href: localizePath(locale, '/terms') },
        { id: 'menu-disclaimer', note: t('legal.disclaimer') },
      ],
    },
  ]

  const panelTabs: { id: EpubPanelTab; label: string }[] = [
    { id: 'contents', label: t('epub.tab.contents') },
    { id: 'search', label: t('word.tab.search') },
    { id: 'notes', label: t('epub.tab.notes') },
    { id: 'listen', label: t('word.tab.listen') },
    { id: 'details', label: t('epub.tab.details') },
  ]
  const panelTitles: Record<EpubPanelTab, string> = {
    contents: t('epub.view.contents'),
    search: t('epub.view.search'),
    notes: t('epub.view.notes'),
    listen: t('word.view.readAloud'),
    details: t('epub.view.details'),
  }
  const bookClasses = ['epub-book', `reading-theme-${settings.theme}`, `font-${settings.font}`, `spacing-${settings.lineSpacing}`, `margins-${settings.margins}`, isPaged ? 'is-paged' : '', isReady ? '' : 'is-sizing'].filter(Boolean).join(' ')
  const pageStyle: CSSProperties = isPaged && pageMetrics ? { height: pageMetrics.height, columnCount: pageMetrics.columns, columnGap: PAGE_GAP_PX, ['--epub-page-height' as string]: `${pageMetrics.height}px` } : {}

  return (
    <div id="docs-workbench" ref={workbenchRef}>
      <SheetIconSprite />
      <TopBar
        format="epub"
        fileName={fileName}
        fileSize={formatFileSize(openedFile.file.size)}
        isModified={false}
        canUndo={false}
        canRedo={false}
        onUndo={() => {}}
        onRedo={() => {}}
        canDownload
        downloadLabel={t('toolbar.download')}
        downloadTip={t('word.downloadTip')}
        onDownload={() => downloadTextFile(fileName, openedFile.contents, 'application/epub+zip')}
        onHome={onClose}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />
      <MenuBar menus={menus} isCompact={isNarrow} label={t('menu.bar')} />
      <Toolbar label={t('epub.toolbar')}>
        <ToolbarButton id="panel-toggle-button" label={t('word.panelToggle')} icon="panel" isPressed={panelTab !== null} isDisabled={!isReady} onClick={() => setPanelTab((tab) => (tab === null ? 'contents' : null))} />
        <ToolbarSeparator />
        <ToolbarButton id="previous-page-button" label={t('epub.previousPage')} icon="previous" isDisabled={!isReady} onClick={() => turnPage(-1)} />
        <ToolbarButton id="next-page-button" label={t('epub.nextPage')} icon="next" isDisabled={!isReady} onClick={() => turnPage(1)} />
        <ToolbarSeparator />
        <ToolbarButton id="reading-text-smaller-button" label={t('word.reading.smaller')} icon="zoom-out" isDisabled={!isReady || textSizePosition <= 0} onClick={() => changeSettings({ textSize: TEXT_SIZES[textSizePosition - 1] })} />
        <span id="reading-text-size" className="zoom-value" dir="ltr" aria-live="polite">
          {settings.textSize}%
        </span>
        <ToolbarButton id="reading-text-larger-button" label={t('word.reading.larger')} icon="zoom-in" isDisabled={!isReady || textSizePosition >= TEXT_SIZES.length - 1} onClick={() => changeSettings({ textSize: TEXT_SIZES[textSizePosition + 1] })} />
        <label className="reading-theme">
          <span className="sr-only">{t('word.reading.theme')}</span>
          <select id="reading-theme-select" value={settings.theme} disabled={!isReady} onChange={(event) => changeSettings({ theme: event.target.value as ReadingTheme })}>
            <option value="light">{t('word.reading.light')}</option>
            <option value="sepia">{t('word.reading.sepia')}</option>
            <option value="dark">{t('word.reading.dark')}</option>
          </select>
        </label>
        <button className="tbtn labelled" id="page-layout-toggle" type="button" aria-pressed={layout === 'pages'} aria-label={t('epub.view.pages')} data-tip={isVerticalBook ? t('epub.verticalScrollOnly') : t('epub.pagesTip')} disabled={!isReady || isVerticalBook} onClick={() => changeSettings({ layout: settings.layout === 'pages' ? 'scroll' : 'pages' })}>
          <Icon name="columns" />
          <span className="desk-only">{t('epub.pagesShort')}</span>
        </button>
        <ToolbarButton id="display-settings-button" label={t('epub.view.display')} icon="settings" isDisabled={!isReady} onClick={() => setOpenDialog('display')} />
        <ToolbarSeparator />
        <ToolbarButton id="bookmark-button" label={t(currentBookmark ? 'epub.removeBookmark' : 'epub.addBookmark')} icon="flag" isPressed={Boolean(currentBookmark)} isDisabled={!isReady} onClick={toggleBookmark} />
        <button className="tbtn labelled" id="highlight-button" type="button" aria-label={t('epub.highlight')} data-tip={t(hasSelection ? 'epub.highlightTip' : 'epub.highlightNoSelection')} disabled={!isReady || !hasSelection || !canHighlight} onMouseDown={(event) => event.preventDefault()} onClick={addHighlight}>
          <Icon name="edit" />
          <span className="desk-only">{t('epub.highlight')}</span>
        </button>
        <ToolbarSeparator />
        <ToolbarButton id="fullscreen-button" label={t(isFullScreen ? 'epub.exitFullScreen' : 'epub.view.fullScreen')} icon={isFullScreen ? 'fullscreen-exit' : 'fullscreen'} isPressed={isFullScreen} isDisabled={!isReady || !canFullScreen} onClick={toggleFullScreen} />
        <ToolbarButton id="print-button" label={t('word.print')} icon="print" isDisabled={!isReady} onClick={printBook} />
        <ViewerAiButtons file={openedFile.file} idPrefix="epub" isReady={isReady} />
      </Toolbar>
      {renderState !== 'failed' && renderState !== 'drm' && (
        <NextSteps
          isReady={isReady}
          steps={[
            { id: 'contents', label: t('epub.view.contents'), onSelect: () => openPanel('contents') },
            { id: 'to-pdf', label: t('epub.nextSteps.toPdf'), onSelect: () => onOpenInTool(openedFile.file, '/epub-to-pdf') },
            { id: 'export-text', label: t('word.nextSteps.exportText'), onSelect: () => exportAs('text') },
          ]}
        />
      )}
      <Notice id="epub-layout-notice" kind="info" role="status" className="word-notice" message={book?.isFixedLayout ? t('epub.msg.fixedLayout') : isVerticalBook ? t('epub.msg.vertical') : ''} />
      <div id="word-studio">
        <main id="main" className={`docs-canvas epub-canvas${isPaged ? ' is-paged' : ''} reading-theme-${settings.theme}`} ref={canvasRef}>
          {renderState === 'loading' && (
            <p id="epub-loading" className="word-loading">
              {t('epub.loading')}
            </p>
          )}
          {renderState === 'failed' && <FatalFileError title={t('epub.error.title')} reason={t('epub.error.reason')} hint={t('epub.error.hint')} onOpenAnotherFile={onOpenAnotherFile} />}
          {renderState === 'drm' && <FatalFileError title={t('epub.error.drmTitle')} reason={t('epub.error.drmReason')} hint={t('epub.error.drmHint')} onOpenAnotherFile={onOpenAnotherFile} />}
          {/* The book keeps its own direction and language; each paragraph reads its own direction inside it. */}
          <div
            id="epub-book"
            ref={bookRef}
            className={bookClasses}
            dir={book?.direction ?? 'ltr'}
            lang={book?.metadata.language || undefined}
            hidden={renderState === 'failed' || renderState === 'drm'}
            style={{ ...pageStyle, fontSize: `${settings.textSize}%` }}
            onClick={onBookClick}
            onPointerDown={(event) => {
              if (event.pointerType === 'touch') swipeStartRef.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerUp={(event) => {
              const start = swipeStartRef.current
              swipeStartRef.current = null
              if (!start || !isPaged) return
              const [movedX, movedY] = [event.clientX - start.x, event.clientY - start.y]
              if (Math.abs(movedX) < SWIPE_MIN_PX || Math.abs(movedX) < Math.abs(movedY)) return
              // A swipe to the left shows what is to the right.
              turnPage((movedX < 0) !== isRightToLeftBook ? 1 : -1)
            }}
          />
        </main>
        {panelTab !== null && isReady && book && (
          <Sidebar
            tabs={panelTabs}
            activeTab={panelTab}
            onTabChange={(tabId) => openPanel(tabId as EpubPanelTab)}
            title={panelTitles[panelTab]}
            subtitle=""
            onClose={() => setPanelTab(null)}
            isSheetOpen
            onSheetToggle={() => setPanelTab(null)}
            sheetSummary={panelTitles[panelTab]}
          >
            {panelTab === 'contents' && <NavigationPanel headings={contentsItems} currentHeadingId={currentContentsItem?.id ?? null} onJump={jumpToId} />}
            {panelTab === 'search' && <SearchPanel viewElement={bookRef.current} viewVersion={blocks.length} isDeletedTextHidden={false} focusRequest={searchFocusRequest} isResultListShown />}
            {panelTab === 'notes' && (
              <EpubNotesPanel
                bookmarks={bookmarks}
                highlights={highlights}
                onJumpToBlock={jumpToBlock}
                onRemoveBookmark={(id) => setBookmarks((current) => current.filter((bookmark) => bookmark.id !== id))}
                onChangeHighlight={(changed) => setHighlights((current) => current.map((highlight) => (highlight.id === changed.id ? changed : highlight)))}
                onRemoveHighlight={(id) => setHighlights((current) => current.filter((highlight) => highlight.id !== id))}
                onExport={() => exportAs('notes')}
              />
            )}
            {panelTab === 'listen' && <ListenPanel viewElement={bookRef.current} viewVersion={blocks.length} />}
            {panelTab === 'details' && <EpubDetailsPanel book={book} fileName={fileName} fileSize={formatFileSize(openedFile.file.size)} wordCount={totalWords} />}
          </Sidebar>
        )}
      </div>
      {/* Drawn from the start, so it does not push the book up when the book is read. */}
      <footer id="epub-status-bar">
        <span id="epub-chapter-title" className="sb epub-status-chapter" dir="auto">
          {isReady ? currentContentsItem?.text ?? book?.metadata.title ?? '' : ''}
        </span>
        <span className="spacer" />
        {isReady && (
          <>
            {isPaged && (
              <span id="epub-page-number" className="sb">
                {t('epub.pageOf', { page: reading.page + 1, total: reading.pageCount })}
              </span>
            )}
            <span id="epub-progress" className="sb">{t('epub.progress', { percent: Math.round(reading.fraction * 100) })}</span>
            <span id="epub-time-left" className="sb desk-only">
              {t('epub.timeLeft', { minutes: minutesLeft })}
            </span>
            <button id="go-to-button" type="button" className="sb" onClick={() => setOpenDialog('go-to')}>
              {t('epub.view.goTo')}
            </button>
          </>
        )}
      </footer>
      {openDialog === 'display' && (
        <ModalDialog id="epub-display-dialog" title={t('epub.view.display')} inWorkbench onClose={() => setOpenDialog(null)}>
          <div className="dlg-body">
            <label className="field">
              {t('epub.display.layout')}
              <select id="epub-layout-select" value={layout} disabled={isVerticalBook} onChange={(event) => changeSettings({ layout: event.target.value as ReaderSettings['layout'] })}>
                <option value="scroll">{t('epub.display.scroll')}</option>
                <option value="pages">{t('epub.display.pages')}</option>
              </select>
            </label>
            <label className="field">
              {t('epub.display.font')}
              <select id="epub-font-select" value={settings.font} onChange={(event) => changeSettings({ font: event.target.value as ReaderSettings['font'] })}>
                <option value="book">{t('epub.display.bookFont')}</option>
                <option value="serif">{t('epub.display.serif')}</option>
                <option value="sans">{t('epub.display.sans')}</option>
              </select>
            </label>
            <label className="field">
              {t('epub.display.lineSpacing')}
              <select id="epub-line-spacing-select" value={settings.lineSpacing} onChange={(event) => changeSettings({ lineSpacing: event.target.value as ReaderSettings['lineSpacing'] })}>
                <option value="book">{t('epub.display.bookSpacing')}</option>
                <option value="normal">{t('epub.display.spacingNormal')}</option>
                <option value="relaxed">{t('epub.display.spacingRelaxed')}</option>
                <option value="loose">{t('epub.display.spacingLoose')}</option>
              </select>
            </label>
            <label className="field">
              {t('epub.display.margins')}
              <select id="epub-margins-select" value={settings.margins} onChange={(event) => changeSettings({ margins: event.target.value as ReaderSettings['margins'] })}>
                <option value="narrow">{t('epub.display.marginsNarrow')}</option>
                <option value="normal">{t('epub.display.marginsNormal')}</option>
                <option value="wide">{t('epub.display.marginsWide')}</option>
              </select>
            </label>
            <label className="field">
              {t('epub.display.highlightColor')}
              <select id="epub-highlight-color-select" value={settings.highlightColor} onChange={(event) => changeSettings({ highlightColor: event.target.value as HighlightColor })}>
                {HIGHLIGHT_COLORS.map((color) => (
                  <option key={color} value={color}>
                    {t(COLOR_LABELS[color])}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="dlg-foot">
            <button id="epub-display-reset-button" type="button" className="btn outline" onClick={() => setSettings(DEFAULT_SETTINGS)}>
              {t('epub.display.reset')}
            </button>
            <span className="spacer" />
            <button id="epub-display-done-button" type="button" className="btn primary" onClick={() => setOpenDialog(null)}>
              {t('epub.display.done')}
            </button>
          </div>
        </ModalDialog>
      )}
      {openDialog === 'go-to' && (
        <ModalDialog id="epub-go-to-dialog" title={t('epub.view.goToTitle')} inWorkbench onClose={() => setOpenDialog(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              jumpToPercent()
            }}
          >
            <div className="dlg-body">
              <label className="field">
                {t('epub.goTo.label')}
                <input id="epub-go-to-input" type="number" min={0} max={100} step={1} dir="ltr" value={goToPercentText} onChange={(event) => setGoToPercentText(event.target.value)} />
              </label>
            </div>
            <div className="dlg-foot">
              <span className="spacer" />
              <button id="epub-go-to-cancel-button" type="button" className="btn outline" onClick={() => setOpenDialog(null)}>
                {t('epub.goTo.cancel')}
              </button>
              <button id="epub-go-to-submit-button" type="submit" className="btn primary">
                {t('epub.goTo.go')}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
      {openDialog === 'image' && zoomedImage && (
        <ModalDialog id="epub-image-dialog" title={zoomedImage.alt || t('epub.imageTitle')} inWorkbench onClose={() => setOpenDialog(null)}>
          <div className="dlg-body epub-image-body">
            <img id="epub-zoomed-image" src={zoomedImage.src} alt={zoomedImage.alt} />
          </div>
        </ModalDialog>
      )}
      {openDialog === 'footnote' && footnote && (
        <ModalDialog id="epub-footnote-dialog" title={t('epub.footnoteTitle')} inWorkbench onClose={() => setOpenDialog(null)}>
          <div className={`dlg-body epub-footnote-body reading-theme-${settings.theme}`} dir={book?.direction ?? 'ltr'} ref={(holder) => holder?.replaceChildren(footnote.cloneNode(true))} />
        </ModalDialog>
      )}
      <DropOverlay />
    </div>
  )
}

/* oxlint-disable react/only-export-components */
// The ePub reader's own side panels: bookmarks, highlights and notes, and the book's details. The contents, search and read aloud
// panels are the Word viewer's (WordPanels.tsx).
import { useT } from '../../i18n'
import type { MessageKey } from '../../i18n'
import type { EpubBook } from './epubBook'

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink'
export const HIGHLIGHT_COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink']
// A highlight is kept as text positions: the paragraph (its place among the book's text blocks) and the character in it, at
// each end, so it can be drawn again on the next visit.
export type BookHighlight = { id: string; startBlock: number; startOffset: number; endBlock: number; endOffset: number; color: HighlightColor; note: string; text: string }
export type BookBookmark = { id: string; blockIndex: number; text: string }

export const COLOR_LABELS: Record<HighlightColor, MessageKey> = { yellow: 'epub.color.yellow', green: 'epub.color.green', blue: 'epub.color.blue', pink: 'epub.color.pink' }

type NotesPanelProps = {
  bookmarks: BookBookmark[]
  highlights: BookHighlight[]
  onJumpToBlock: (blockIndex: number) => void
  onRemoveBookmark: (id: string) => void
  onChangeHighlight: (highlight: BookHighlight) => void
  onRemoveHighlight: (id: string) => void
  onExport: () => void
}

export function EpubNotesPanel({ bookmarks, highlights, onJumpToBlock, onRemoveBookmark, onChangeHighlight, onRemoveHighlight, onExport }: NotesPanelProps) {
  const { t } = useT()
  return (
    <>
      <div className="sec">
        <div className="sec-title">{t('epub.notes.bookmarks')}</div>
        {bookmarks.length === 0 ? (
          <p className="word-panel-note">{t('epub.notes.noBookmarks')}</p>
        ) : (
          <ol className="epub-note-list">
            {bookmarks.map((bookmark, position) => (
              <li key={bookmark.id} className="epub-note-row">
                <button id={`epub-bookmark-${position}`} type="button" className="epub-note-quote" dir="auto" onClick={() => onJumpToBlock(bookmark.blockIndex)}>
                  {bookmark.text}
                </button>
                <button id={`epub-bookmark-remove-${position}`} type="button" className="btn icon sm" aria-label={t('epub.notes.removeBookmark')} data-tip={t('epub.notes.removeBookmark')} data-tip-align="end" onClick={() => onRemoveBookmark(bookmark.id)}>
                  <svg className="ico sm" aria-hidden="true">
                    <use href="#i-trash" />
                  </svg>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="sec">
        <div className="sec-title">{t('epub.notes.highlights')}</div>
        {highlights.length === 0 ? (
          <p className="word-panel-note">{t('epub.notes.noHighlights')}</p>
        ) : (
          <ol className="epub-note-list">
            {highlights.map((highlight, position) => (
              <li key={highlight.id} className={`epub-highlight-card color-${highlight.color}`}>
                <button id={`epub-highlight-${position}`} type="button" className="epub-note-quote" dir="auto" onClick={() => onJumpToBlock(highlight.startBlock)}>
                  {highlight.text}
                </button>
                <label className="field">
                  {t('epub.notes.note')}
                  <textarea id={`epub-highlight-note-${position}`} dir="auto" rows={2} value={highlight.note} placeholder={t('epub.notes.notePlaceholder')} onChange={(event) => onChangeHighlight({ ...highlight, note: event.target.value })} />
                </label>
                <div className="epub-highlight-actions">
                  <label className="field">
                    <span className="sr-only">{t('epub.notes.color')}</span>
                    <select id={`epub-highlight-color-${position}`} value={highlight.color} onChange={(event) => onChangeHighlight({ ...highlight, color: event.target.value as HighlightColor })}>
                      {HIGHLIGHT_COLORS.map((color) => (
                        <option key={color} value={color}>
                          {t(COLOR_LABELS[color])}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button id={`epub-highlight-remove-${position}`} type="button" className="btn outline sm" onClick={() => onRemoveHighlight(highlight.id)}>
                    {t('epub.notes.removeHighlight')}
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="sec">
        <button id="epub-notes-export-button" type="button" className="btn outline" disabled={bookmarks.length === 0 && highlights.length === 0} onClick={onExport}>
          {t('epub.notes.export')}
        </button>
        <p className="word-panel-note">{t('epub.notes.storedHere')}</p>
      </div>
    </>
  )
}

const formatCount = (count: number) => count.toLocaleString('en-US')

export function EpubDetailsPanel({ book, fileName, fileSize, wordCount }: { book: EpubBook; fileName: string; fileSize: string; wordCount: number }) {
  const { t, tp } = useT()
  const { metadata } = book
  const rows: [string, MessageKey, string][] = [
    ['title', 'epub.details.title', metadata.title],
    ['author', 'epub.details.author', metadata.creators.join(', ')],
    ['language', 'epub.details.language', metadata.language],
    ['publisher', 'epub.details.publisher', metadata.publisher],
    ['date', 'epub.details.date', metadata.date],
    ['subjects', 'epub.details.subjects', metadata.subjects.join(', ')],
    ['identifier', 'epub.details.identifier', metadata.identifier],
    ['rights', 'epub.details.rights', metadata.rights],
  ]
  return (
    <>
      {book.coverUrl && (
        <div className="sec epub-cover">
          <img id="epub-details-cover" src={book.coverUrl} alt={t('epub.details.cover')} />
        </div>
      )}
      <div className="sec">
        <div className="sec-title">{t('epub.details.book')}</div>
        <dl className="word-info-list" id="epub-details-list">
          {rows
            .filter(([, , value]) => value)
            .map(([key, labelKey, value]) => (
              <div key={key} className="word-info-row">
                <dt>{t(labelKey)}</dt>
                <dd id={`epub-details-${key}`} dir="auto">
                  {value}
                </dd>
              </div>
            ))}
        </dl>
        {metadata.description && (
          <p id="epub-details-description" className="epub-description" dir="auto">
            {metadata.description}
          </p>
        )}
      </div>
      <div className="sec">
        <div className="sec-title">{t('word.info.counts')}</div>
        <dl className="word-info-list">
          <dt>{t('epub.details.chapters')}</dt>
          <dd id="epub-details-chapters">{formatCount(book.chapters.length)}</dd>
          <dt>{t('word.info.words')}</dt>
          <dd id="epub-details-words">{formatCount(wordCount)}</dd>
          <dt>{t('word.info.readingTimeLabel')}</dt>
          <dd id="epub-details-reading-time">{tp('word.info.readingTime', Math.max(1, Math.ceil(wordCount / 230)))}</dd>
          <dt>{t('epub.details.layout')}</dt>
          <dd id="epub-details-layout">{t(book.isFixedLayout ? 'epub.details.fixedLayout' : 'epub.details.reflowable')}</dd>
          <dt>{t('word.info.file')}</dt>
          <dd dir="auto">
            <bdi>{fileName}</bdi> · {fileSize}
          </dd>
        </dl>
      </div>
    </>
  )
}

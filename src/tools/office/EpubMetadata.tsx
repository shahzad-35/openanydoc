// Edit an ePub's details: the title, author, language, publisher, description and cover shown, changed, and saved in a new .epub
// (writeEpubMetadata in epubBook.ts). Everything else in the book is kept as it is.
import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import type { MessageKey } from '../../i18n'
import type { ToolProps } from '../registry'
import { baseNameOf } from '../pdf/PdfToolParts'
import { OfficeToolLayout, OfficeToolProblem, fieldClass, panelClass, useOfficeTask } from './OfficeToolParts'
import { EpubReadError } from '../../formats/epub/epubBook'
import type { EditableMetadata } from '../../formats/epub/epubBook'

const EPUB_TYPE = 'application/epub+zip'
const FIELDS: { key: keyof EditableMetadata; labelKey: MessageKey; isLong?: boolean }[] = [
  { key: 'title', labelKey: 'epub.details.title' },
  { key: 'author', labelKey: 'epub.details.author' },
  { key: 'language', labelKey: 'epub.details.language' },
  { key: 'publisher', labelKey: 'epub.details.publisher' },
  { key: 'description', labelKey: 'epub.details.description', isLong: true },
]

const toolProblemOf = (error: unknown) => new OfficeToolProblem(error instanceof EpubReadError && error.reason === 'drm' ? 'epub.error.drmShort' : 'epub.error.notEpub')

export function EpubMetadata({ files, onResult }: ToolProps) {
  const { t } = useT()
  const task = useOfficeTask()
  const file = files[0]
  const [shown, setShown] = useState<{ file: File; fields: EditableMetadata; coverUrl: string | null } | null>(null)
  const [newCover, setNewCover] = useState<{ file: File; previewUrl: string } | null>(null)
  const { setErrorKey } = task

  useEffect(() => {
    let isCurrent = true
    let closeBook = () => {}
    Promise.all([import('../../formats/epub/epubBook'), file.arrayBuffer()])
      .then(([{ closeEpubBook, readEpubBook }, bytes]) => {
        const book = readEpubBook(new Uint8Array(bytes))
        closeBook = () => closeEpubBook(book)
        if (!isCurrent) return closeBook()
        const { title, creators, language, publisher, description } = book.metadata
        setShown({ file, fields: { title, author: creators.join(', '), language, publisher, description }, coverUrl: book.coverUrl })
      })
      .catch((error: unknown) => isCurrent && setErrorKey(toolProblemOf(error).messageKey))
    return () => {
      isCurrent = false
      closeBook()
    }
  }, [file, setErrorKey])

  useEffect(
    () => () => {
      if (newCover) URL.revokeObjectURL(newCover.previewUrl)
    },
    [newCover],
  )

  const metadata = shown?.file === file ? shown : null
  const setField = (key: keyof EditableMetadata, value: string) => metadata && setShown({ ...metadata, fields: { ...metadata.fields, [key]: value } })
  return (
    <OfficeToolLayout
      toolId="epub-metadata"
      hintKey="epub.metadata.hint"
      files={files}
      task={task}
      buttonKey="epub.metadata.button"
      canRun={metadata !== null && metadata.fields.title.trim() !== ''}
      onRun={() =>
        void task.run(async () => {
          if (!metadata) return
          const { writeEpubMetadata } = await import('../../formats/epub/epubBook')
          const cover = newCover ? { bytes: new Uint8Array(await newCover.file.arrayBuffer()), mediaType: newCover.file.type === 'image/png' ? 'image/png' : 'image/jpeg' } : null
          const bytes = await writeEpubMetadata(new Uint8Array(await file.arrayBuffer()), metadata.fields, cover).catch((error: unknown) => {
            throw toolProblemOf(error)
          })
          onResult(new File([bytes as BlobPart], `${baseNameOf(file.name)}-edited.epub`, { type: EPUB_TYPE }))
        })
      }
    >
      {metadata && (
        <div id="epub-metadata-fields" className={panelClass}>
          {FIELDS.map(({ key, labelKey, isLong }) => (
            <label key={key} className="block text-sm font-medium">
              {t(labelKey)}
              {isLong ? (
                <textarea id={`epub-metadata-${key}-input`} dir="auto" rows={3} value={metadata.fields[key]} onChange={(event) => setField(key, event.target.value)} className="mt-1 w-full rounded-[14px] border-2 border-rule bg-paper-raised p-3 text-base" />
              ) : (
                <input id={`epub-metadata-${key}-input`} type="text" dir={key === 'language' ? 'ltr' : 'auto'} value={metadata.fields[key]} onChange={(event) => setField(key, event.target.value)} className={`mt-1 block w-full ${fieldClass}`} />
              )}
            </label>
          ))}
          <p className="text-sm text-ink-soft">{t('epub.metadata.languageHint')}</p>
          <div className="flex flex-wrap items-center gap-4">
            {(newCover?.previewUrl ?? metadata.coverUrl) && <img id="epub-metadata-cover-preview" src={newCover?.previewUrl ?? metadata.coverUrl ?? ''} alt={t('epub.details.cover')} className="h-32 w-auto rounded-[8px] border-2 border-rule" />}
            <label className="block text-sm font-medium">
              {t(metadata.coverUrl || newCover ? 'epub.metadata.replaceCover' : 'epub.metadata.addCover')}
              <input
                id="epub-metadata-cover-input"
                type="file"
                accept="image/jpeg,image/png"
                className="mt-1 block text-sm"
                onChange={(event) => {
                  const picture = event.target.files?.[0]
                  if (picture) setNewCover({ file: picture, previewUrl: URL.createObjectURL(picture) })
                }}
              />
            </label>
          </div>
        </div>
      )}
    </OfficeToolLayout>
  )
}

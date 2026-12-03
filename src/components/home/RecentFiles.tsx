import { useEffect, useRef, useState } from 'react'
import { isolateLeftToRight, isolateText, useT } from '../../i18n'
import {
  canKeepOnDevice,
  clearRecentFiles,
  keepRecentFilesOnDevice,
  loadKeptRecentFiles,
  markRecentFilesShown,
  removeRecentFile,
  useRecentFiles,
} from '../../recentFiles'
import type { RecentFile } from '../../recentFiles'
import { formatFileSize } from '../../useFileIntake'
import type { LoadResult } from '../../useFileIntake'
import { viewers } from '../../viewers'
import type { Viewer } from '../../viewers'
import { MiniFormatIcon } from '../KitIcon'
import type { MiniFormat } from '../KitIcon'
import { useToast } from '../Messages'
import { useHasMounted } from '../NewBadge'

type RecentFilesIntake = {
  isReading: boolean
  openFilePicker: () => void
  openRememberedFile: (file: File, handle: FileSystemFileHandle | null) => Promise<LoadResult>
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
}

const miniFormatByViewerId: Record<Viewer['id'], MiniFormat> = {
  csv: 'csv',
  text: 'txt',
  json: 'json',
  excel: 'xlsx',
  word: 'docx',
  pdf: 'pdf',
  powerpoint: 'pptx',
  image: 'image',
  epub: 'epub',
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

async function hasReadPermission(handle: PermissionHandle) {
  if (!handle.queryPermission) return true
  if ((await handle.queryPermission({ mode: 'read' })) === 'granted') return true
  if (!handle.requestPermission) return false
  return (await handle.requestPermission({ mode: 'read' })) === 'granted'
}

export default function RecentFiles({ intake }: { intake: RecentFilesIntake }) {
  const { t, locale } = useT()
  const { showToast } = useToast()
  const hasMounted = useHasMounted()
  const { entries, isKept } = useRecentFiles()
  const [openingEntryId, setOpeningEntryId] = useState<string | null>(null)
  const [isKeeping, setIsKeeping] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [renderedAt] = useState(Date.now)
  const focusAfterChange = useRef<'clear' | number | null>(null)

  useEffect(() => {
    void loadKeptRecentFiles()
  }, [])

  const hasEntries = entries.length > 0
  const hasMarkedShown = useRef(false)
  useEffect(() => {
    if (!hasEntries || hasMarkedShown.current) return
    hasMarkedShown.current = true
    markRecentFilesShown()
  }, [hasEntries])

  useEffect(() => {
    const target = focusAfterChange.current
    if (target === null) return
    focusAfterChange.current = null
    const targetId = target === 'clear' ? 'recent-files-clear-button' : `recent-file-open-button-${target}`
    document.getElementById(targetId)?.focus()
  }, [entries, isKept])

  if (!hasMounted || entries.length === 0) return null

  const isBusy = intake.isReading || openingEntryId !== null
  const canOfferKeep = canKeepOnDevice() && !isKept && entries.some((entry) => entry.handle)
  const relativeTime = new Intl.RelativeTimeFormat(`${locale}-u-nu-latn`, { numeric: 'auto' })

  const describeAge = (openedAt: number) => {
    const age = renderedAt - openedAt
    if (age < MINUTE) return t('home.recent.justNow')
    if (age < HOUR) return relativeTime.format(-Math.floor(age / MINUTE), 'minute')
    if (age < DAY) return relativeTime.format(-Math.floor(age / HOUR), 'hour')
    return relativeTime.format(-Math.floor(age / DAY), 'day')
  }

  const describeEntry = (entry: RecentFile) => {
    if (openingEntryId === entry.id) return t('drop.reading')
    if (!entry.file && !entry.handle) return t('home.recent.chooseAgain')
    return t('home.recent.meta', {
      format: viewers.find((viewer) => viewer.id === entry.viewerId)?.label ?? '',
      size: isolateLeftToRight(formatFileSize(entry.size)),
      time: describeAge(entry.openedAt),
    })
  }

  const chooseFileAction = { label: t('drop.chooseFile'), onClick: intake.openFilePicker }

  const reportFileGone = (entry: RecentFile) => {
    removeRecentFile(entry.id)
    showToast({ kind: 'error', message: t('home.recent.fileGone'), description: t('home.recent.fileGoneDetail'), action: chooseFileAction })
  }

  const reopenEntry = async (entry: RecentFile) => {
    if (!entry.file && !entry.handle) {
      intake.openFilePicker()
      return
    }
    setOpeningEntryId(entry.id)
    try {
      let file = entry.file
      if (!file && entry.handle) {
        if (!(await hasReadPermission(entry.handle))) {
          showToast({ kind: 'info', message: t('home.recent.permissionDenied'), description: t('home.recent.permissionDeniedDetail'), action: chooseFileAction })
          return
        }
        try {
          file = await entry.handle.getFile()
        } catch {
          reportFileGone(entry)
          return
        }
      }
      if (file && (await intake.openRememberedFile(file, entry.handle)) === 'gone') reportFileGone(entry)
    } finally {
      setOpeningEntryId(null)
    }
  }

  const removeEntry = (entry: RecentFile, position: number) => {
    focusAfterChange.current = position < entries.length - 1 ? position + 1 : position
    if (entries.length === 1) {
      focusAfterChange.current = null
      document.getElementById('choose-file-button')?.focus()
    }
    removeRecentFile(entry.id)
    setStatusText(t('home.recent.removed'))
  }

  const clearEntries = () => {
    const restore = clearRecentFiles()
    document.getElementById('choose-file-button')?.focus()
    showToast({ kind: 'success', message: t('home.recent.cleared'), action: { label: t('home.recent.undo'), onClick: restore } })
  }

  const keepEntries = async () => {
    setIsKeeping(true)
    focusAfterChange.current = 'clear'
    try {
      await keepRecentFilesOnDevice()
      showToast({ kind: 'success', message: t('home.recent.kept'), description: t('home.recent.keptDetail') })
    } catch {
      focusAfterChange.current = null
      showToast({
        kind: 'error',
        message: t('home.recent.keepFailed').replace('OpenAnyDoc', isolateLeftToRight('OpenAnyDoc')),
        description: t('home.recent.keepFailedDetail'),
      })
    } finally {
      setIsKeeping(false)
    }
  }

  return (
    <section id="recent-files" aria-labelledby="recent-files-heading" className="mx-auto mt-2 max-w-[480px] rounded-[22px] border-2 border-rule bg-paper-raised p-2 text-start">
      <div className="flex h-11 items-center gap-2 ps-3">
        <div className="flex min-w-0 flex-1 items-baseline gap-1">
          <h2 id="recent-files-heading" className="shrink-0 text-sm font-semibold text-ink">{t('home.recent.heading')}</h2>
          <span aria-hidden="true" className="text-sm text-ink-soft">·</span>
          <span id="recent-files-scope" className="truncate text-sm text-ink-soft">{isKept ? t('home.recent.scopeDevice') : t('home.recent.scopeTab')}</span>
        </div>
        <button id="recent-files-clear-button" type="button" disabled={isBusy} onClick={clearEntries} className="btn btn--quiet btn--compact press">
          {t('home.recent.clear')}
        </button>
      </div>
      <ul id="recent-files-list" className="mt-1">
        {entries.map((entry, index) => {
          const position = index + 1
          const isOpening = openingEntryId === entry.id
          return (
            <li key={entry.id} id={`recent-file-${position}`} className={`flex items-center gap-1 ${entry.isNew ? 'recent-file-in' : ''}`}>
              <button
                id={`recent-file-open-button-${position}`}
                type="button"
                disabled={isBusy}
                aria-busy={isOpening}
                onClick={() => void reopenEntry(entry)}
                className="flex h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[14px] px-3 text-start transition-colors duration-200 hover:bg-surface disabled:cursor-not-allowed disabled:text-ink-3"
              >
                <MiniFormatIcon format={miniFormatByViewerId[entry.viewerId]} size={24} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate rtl:text-right text-sm font-semibold leading-5 text-ink">{entry.name}</span>
                  <span className="block truncate text-sm leading-5 text-ink-soft">{describeEntry(entry)}</span>
                </span>
              </button>
              <button
                id={`recent-file-remove-button-${position}`}
                type="button"
                disabled={isBusy}
                aria-label={t('home.recent.remove', { name: isolateText(entry.name) })}
                onClick={() => removeEntry(entry, index)}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-ink-3 transition-colors duration-200 hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </li>
          )
        })}
      </ul>
      {canOfferKeep && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-rule px-3 pt-2 pb-1">
          <p id="recent-files-keep-note" className="text-sm text-ink-soft">{t('home.recent.keepNote')}</p>
          <button id="recent-files-keep-button" type="button" disabled={isKeeping || isBusy} onClick={() => void keepEntries()} className="btn btn--quiet btn--compact press">
            {isKeeping ? t('tools.working') : t('home.recent.keep')}
          </button>
        </div>
      )}
      <p id="recent-files-status" role="status" className="sr-only">{statusText}</p>
    </section>
  )
}

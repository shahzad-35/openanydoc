import { useSyncExternalStore } from 'react'
import { findViewerForFileName, type Viewer } from './viewers'

export type RecentFile = {
  id: string
  name: string
  size: number
  lastModified: number
  openedAt: number
  viewerId: Viewer['id']
  // The File the visitor chose, kept only in this tab's memory. Null for an entry loaded from the device.
  file: File | null
  // The browser's permission to open the file again (Chrome and Edge on desktop). Null when there is none.
  handle: FileSystemFileHandle | null
  // True until the panel has shown the entry once, so only a new row animates.
  isNew: boolean
}

type RecentFilesState = { entries: RecentFile[]; isKept: boolean }

type StoredRecentFile = Pick<RecentFile, 'id' | 'name' | 'size' | 'lastModified' | 'openedAt' | 'viewerId'>

const MAX_RECENT_FILES = 5
const STORAGE_KEY = 'openanydoc-recent-files'
const DATABASE_NAME = 'openanydoc-recent-files'
const HANDLES_STORE = 'handles'
const EMPTY_STATE: RecentFilesState = { entries: [], isKept: false }

let state: RecentFilesState = EMPTY_STATE
let nextEntryNumber = 0
const listeners = new Set<() => void>()

function setState(next: RecentFilesState) {
  state = next
  listeners.forEach((listener) => listener())
  if (next.isKept) void writeKeptFiles(next.entries).catch(() => {})
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useRecentFiles() {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY_STATE)
}

export function rememberOpenedFile(file: File, handle: FileSystemFileHandle | null) {
  const viewer = findViewerForFileName(file.name)
  if (!viewer) return
  const isSameFile = (entry: RecentFile) =>
    entry.name === file.name && entry.size === file.size && entry.lastModified === file.lastModified
  const earlier = state.entries.find(isSameFile)
  const entry: RecentFile = {
    id: earlier?.id ?? `recent-${Date.now()}-${nextEntryNumber++}`,
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    openedAt: Date.now(),
    viewerId: viewer.id,
    file,
    handle: handle ?? earlier?.handle ?? null,
    isNew: !earlier,
  }
  const others = state.entries.filter((candidate) => !isSameFile(candidate))
  setState({ ...state, entries: [entry, ...others].slice(0, MAX_RECENT_FILES) })
}

export function markRecentFilesShown() {
  if (!state.entries.some((entry) => entry.isNew)) return
  state = { ...state, entries: state.entries.map((entry) => (entry.isNew ? { ...entry, isNew: false } : entry)) }
}

export function removeRecentFile(entryId: string) {
  setState({ ...state, entries: state.entries.filter((entry) => entry.id !== entryId) })
}

// Forgets the list and stops keeping it on this device. The returned function puts it back, as the toast's Undo does.
export function clearRecentFiles() {
  const before = state
  state = EMPTY_STATE
  listeners.forEach((listener) => listener())
  releaseReservedSlot()
  void deleteKeptFiles().catch(() => {})
  return () => {
    if (state.entries.length > 0) return
    setState({ entries: before.entries.map((entry) => ({ ...entry, isNew: false })), isKept: before.isKept })
  }
}

export function canKeepOnDevice() {
  return typeof window !== 'undefined' && 'showOpenFilePicker' in window && typeof indexedDB !== 'undefined'
}

// Writes the list to this device. Rejects when the browser refuses; the list then stays in this tab only.
export async function keepRecentFilesOnDevice() {
  await writeKeptFiles(state.entries)
  state = { ...state, isKept: true }
  listeners.forEach((listener) => listener())
}

// Runs once after mount. Leaves the tab's own entries first, then adds the kept ones that are not already in the list.
export async function loadKeptRecentFiles() {
  let stored: StoredRecentFile[]
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    stored = Array.isArray(parsed) ? parsed.filter(isStoredRecentFile) : []
  } catch {
    releaseReservedSlot()
    return
  }
  if (stored.length === 0) {
    releaseReservedSlot()
    return
  }
  let handles: Map<string, FileSystemFileHandle>
  try {
    handles = await readKeptHandles()
  } catch {
    handles = new Map()
  }
  const keptEntries: RecentFile[] = stored.map((item) => ({
    ...item,
    file: null,
    handle: handles.get(item.id) ?? null,
    isNew: false,
  }))
  const isInList = (item: RecentFile) =>
    state.entries.some((entry) => entry.name === item.name && entry.size === item.size && entry.lastModified === item.lastModified)
  const merged = [...state.entries, ...keptEntries.filter((item) => !isInList(item))].slice(0, MAX_RECENT_FILES)
  state = { entries: merged, isKept: true }
  listeners.forEach((listener) => listener())
  releaseReservedSlot()
}

function releaseReservedSlot() {
  if (typeof document !== 'undefined') delete document.documentElement.dataset.recentFiles
}

function isStoredRecentFile(value: unknown): value is StoredRecentFile {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    typeof item.size === 'number' &&
    typeof item.lastModified === 'number' &&
    typeof item.openedAt === 'number' &&
    typeof item.viewerId === 'string'
  )
}

function openHandlesDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(HANDLES_STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
  })
}

function finishTransaction(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

async function writeKeptFiles(entries: RecentFile[]) {
  const entriesWithHandle = entries.filter((entry) => entry.handle)
  const stored: StoredRecentFile[] = entriesWithHandle.map(({ id, name, size, lastModified, openedAt, viewerId }) => ({
    id,
    name,
    size,
    lastModified,
    openedAt,
    viewerId,
  }))
  const database = await openHandlesDatabase()
  try {
    const transaction = database.transaction(HANDLES_STORE, 'readwrite')
    const handlesStore = transaction.objectStore(HANDLES_STORE)
    handlesStore.clear()
    entriesWithHandle.forEach((entry) => handlesStore.put(entry.handle, entry.id))
    await finishTransaction(transaction)
  } finally {
    database.close()
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
}

async function readKeptHandles() {
  const database = await openHandlesDatabase()
  try {
    const handlesStore = database.transaction(HANDLES_STORE, 'readonly').objectStore(HANDLES_STORE)
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const request = handlesStore.getAllKeys()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const values = await new Promise<FileSystemFileHandle[]>((resolve, reject) => {
      const request = handlesStore.getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return new Map(keys.map((key, index) => [String(key), values[index]]))
  } finally {
    database.close()
  }
}

async function deleteKeptFiles() {
  if (typeof localStorage === 'undefined' || typeof indexedDB === 'undefined') return
  localStorage.removeItem(STORAGE_KEY)
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => resolve()
  })
}

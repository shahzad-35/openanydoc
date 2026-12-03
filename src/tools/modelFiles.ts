// The on-device AI tools' runtimes and models are files of this site under /models/ (DECISIONS.md, Batches 6 and 7, and
// 2026-12-02). They are read when a file is chosen, never on a mere visit, with their bytes counted for the progress bar, and then
// kept by the browser and the service worker. A file's name changes whenever its content does (a hash or a version in the name),
// so /models/* is cached for good (public/_headers, src/sw.ts).
import { useEffect, useRef, useState } from 'react'

// `bytes` is the file's size as stored, used when the response has no Content-Length (the host compresses .wasm and .js on the way).
export type ModelFile = { url: string; bytes: number }
export type ModelDownload = { bytesRead: number; totalBytes: number }

// The file as the service worker keeps it (src/sw.ts), or null when it has to be read from the site (or the browser's own cache,
// where a file read before the service worker took over the page is kept).
async function readKeptFile(url: string) {
  const keptResponse = 'caches' in window ? await caches.match(url).catch(() => undefined) : undefined
  return keptResponse ? new Uint8Array(await keptResponse.arrayBuffer()) : null
}

async function downloadFile(file: ModelFile, onBytesRead: (bytesRead: number, totalBytes: number) => void) {
  const response = await fetch(file.url)
  if (!response.ok || !response.body) throw new Error(`Could not read ${file.url}`)
  const contentLength = Number(response.headers.get('Content-Length'))
  const totalBytes = contentLength > 0 && !response.headers.has('Content-Encoding') ? contentLength : file.bytes
  const chunks: Uint8Array[] = []
  let bytesRead = 0
  const reader = response.body.getReader()
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    chunks.push(chunk.value)
    bytesRead += chunk.value.length
    onBytesRead(bytesRead, Math.max(totalBytes, bytesRead))
  }
  onBytesRead(bytesRead, bytesRead)
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer())
}

// A .gz file is unpacked here, unless the server already did (Vite's dev server sends .gz with Content-Encoding: gzip).
async function unpackGzip(bytes: Uint8Array) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}

// The files' bytes, unpacked. Those not yet on the device are downloaded together and `onDownload` hears their bytes so far; it is
// never called when every file was already kept.
export async function readModelFiles(files: ModelFile[], onDownload: (download: ModelDownload) => void) {
  const keptFiles = await Promise.all(files.map((file) => readKeptFile(file.url)))
  const downloadByUrl = new Map(files.filter((_, index) => !keptFiles[index]).map((file) => [file.url, { bytesRead: 0, totalBytes: file.bytes }]))
  const reportDownload = () => {
    const downloads = [...downloadByUrl.values()]
    onDownload({ bytesRead: downloads.reduce((sum, download) => sum + download.bytesRead, 0), totalBytes: downloads.reduce((sum, download) => sum + download.totalBytes, 0) })
  }
  if (downloadByUrl.size > 0) reportDownload()
  const readFiles = await Promise.all(
    files.map(
      (file, index) =>
        keptFiles[index] ??
        downloadFile(file, (bytesRead, totalBytes) => {
          downloadByUrl.set(file.url, { bytesRead, totalBytes })
          reportDownload()
        }),
    ),
  )
  return Promise.all(readFiles.map((bytes, index) => (files[index].url.endsWith('.gz') ? unpackGzip(bytes) : bytes)))
}

// A tool's model files, read as soon as a file is chosen: `need` names what the chosen options need (null while no file is chosen)
// and `read` reads it. The tool's action awaits `whenRead()`; a read that failed is started again there, so a retry is clean.
// `download` is set from the first downloaded byte until the read is done (nothing when every file was kept).
export function useModelRead<Result>(need: string | null, read: (onDownload: (download: ModelDownload) => void) => Promise<Result>) {
  const [download, setDownload] = useState<{ need: string; progress: ModelDownload } | null>(null)
  const startedRef = useRef<{ need: string; promise: Promise<Result> } | null>(null)
  const readRef = useRef(read)
  useEffect(() => {
    readRef.current = read
  })

  function whenRead() {
    const neededNow = need ?? ''
    if (startedRef.current?.need === neededNow) return startedRef.current.promise
    const started = { need: neededNow, promise: readRef.current((progress) => setDownload({ need: neededNow, progress })) }
    startedRef.current = started
    const clearDownload = () => setDownload((current) => (current?.need === neededNow ? null : current))
    started.promise.then(clearDownload, () => {
      if (startedRef.current === started) startedRef.current = null
      clearDownload()
    })
    return started.promise
  }

  useEffect(() => {
    if (need) whenRead().catch(() => {})
    // whenRead reads `need` from this render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [need])

  return { download: download?.need === need ? download.progress : null, whenRead, forget: () => (startedRef.current = null) }
}

// OCR PDF and Image to text: pages that are pictures (scans, photos) are read by tesseract.js (Apache-2.0) in its own worker, and the words found are
// laid over the unchanged pages as invisible text (pdfTools.worker.ts, `text-layer-pdf`), so the PDF can be searched, selected and
// copied; Image to text gives the words of pictures as text. tesseract's worker, its WebAssembly core and the English and Arabic language data are files on this site (/models/), read
// when a file is chosen and then kept by the browser; nothing goes anywhere else (DECISIONS.md, Batch 6).
import { useState } from 'react'
import { useT } from '../../i18n'
import type { MessageKey } from '../../i18n'
import { Notice } from '../../components/Messages'
import { decodeImage } from '../../formats/image/imageFiles'
import TextResultPanel from '../ai/TextResultPanel'
import type { ToolProps } from '../registry'
import { runPdfTask } from './pdfTasks'
import type { LayerWord } from './pdfTasks'
import { readModelFiles, useModelRead } from '../modelFiles'
import type { ModelDownload, ModelFile } from '../modelFiles'
import { ModelDownloadBar, PdfThumbnailGrid, ProgressBar, baseNameOf, pdfResultFile, problemMessageKey, useOpenedPdfs } from './PdfToolParts'
import type { GridCard } from './PdfToolParts'

type OcrLanguage = 'eng' | 'ara' | 'ara+eng'

// Pages are drawn at 250 dots per inch for reading: sharp enough for small print, small enough to stay quick.
const READING_DPI = 250
const POINTS_PER_INCH = 72
// A page with at least this many characters of text already has a text layer and is left as it is.
const TEXT_PAGE_CHARACTERS = 40
const LOWEST_WORD_CONFIDENCE = 45
// The tesseract files: from node_modules while developing, copied into versioned folders of /models/ by the build
// (build-static-pages.mjs). The language data is kept gzipped, and tesseract unpacks it.
const TESSERACT_FOLDERS = import.meta.env.DEV ? { worker: '/node_modules/tesseract.js/dist/', core: '/node_modules/tesseract.js-core/' } : { worker: '/models/tesseract.js-7.0.0/', core: '/models/tesseract.js-core-7.0.0/' }
const LANGUAGE_DATA_FOLDER = '/models/tessdata_fast-4.1.0'
const LANGUAGE_DATA_BYTES: Record<string, number> = { eng: 1_967_599, ara: 716_700 }
// wasm-feature-detect's test modules for relaxed SIMD and SIMD: tesseract picks its core with the same tests, and the core is
// named here so it is downloaded with the bar, before tesseract's worker loads it from the cache.
const RELAXED_SIMD_TEST = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11])
const SIMD_TEST = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
const fieldClass = 'control-shape min-h-11 border-2 border-rule bg-paper-raised px-3 text-ink'

function ocrFiles(language: OcrLanguage) {
  const coreName = WebAssembly.validate(RELAXED_SIMD_TEST) ? 'tesseract-core-relaxedsimd-lstm.wasm.js' : WebAssembly.validate(SIMD_TEST) ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'
  const worker: ModelFile = { url: `${TESSERACT_FOLDERS.worker}worker.min.js`, bytes: 111_307 }
  const core: ModelFile = { url: `${TESSERACT_FOLDERS.core}${coreName}`, bytes: 3_900_000 }
  const languageData = language.split('+').map((code): ModelFile => ({ url: `${LANGUAGE_DATA_FOLDER}/${code}.traineddata.gz`, bytes: LANGUAGE_DATA_BYTES[code] }))
  return { worker, core, all: [worker, core, ...languageData] }
}

// Reads the reader's files for a language into the browser's cache, where tesseract's worker then finds them.
async function downloadOcrFiles(language: OcrLanguage, onDownload: (download: ModelDownload) => void) {
  await readModelFiles(ocrFiles(language).all, onDownload)
}

// tesseract's worker for a language, or null when its files couldn't be loaded. No copy of the language data in IndexedDB (the
// Privacy page lists what the site stores); the HTTP cache and the service worker keep /models/*.
async function createOcrWorker(language: OcrLanguage) {
  const { createWorker, OEM } = await import('tesseract.js')
  const { worker, core } = ocrFiles(language)
  return createWorker(language, OEM.LSTM_ONLY, { workerPath: worker.url, corePath: core.url, langPath: LANGUAGE_DATA_FOLDER, gzip: true, workerBlobURL: false, cacheMethod: 'none' }).catch(() => null)
}

function OcrLanguageSelect({ language, onLanguageChange }: { language: OcrLanguage; onLanguageChange: (language: OcrLanguage) => void }) {
  const { t } = useT()
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {t('tools.ocr.language')}
      <select id="ocr-language-select" value={language} onChange={(event) => onLanguageChange(event.target.value as OcrLanguage)} className={fieldClass}>
        <option value="eng">{t('tools.ocr.english')}</option>
        <option value="ara">{t('tools.ocr.arabic')}</option>
        <option value="ara+eng">{t('tools.ocr.both')}</option>
      </select>
    </label>
  )
}

export default function OcrPdf({ files, onResult }: ToolProps) {
  const { locale, t } = useT()
  const file = files[0]
  const opened = useOpenedPdfs(files).get(file)
  const pdfDocument = opened && 'document' in opened ? opened.document : null
  const [language, setLanguage] = useState<OcrLanguage>(locale === 'ar' ? 'ara+eng' : 'eng')
  const [isTextPageSkipped, setIsTextPageSkipped] = useState(true)
  const [progress, setProgress] = useState<{ done: number; total: number; key: MessageKey } | null>(null)
  const [message, setMessage] = useState<{ file: File; key: MessageKey } | null>(null)
  const modelRead = useModelRead(pdfDocument ? language : null, (onDownload) => downloadOcrFiles(language, onDownload))
  const cards: GridCard[] = pdfDocument ? Array.from({ length: pdfDocument.numPages }, (_, pageIndex) => ({ key: `page-${pageIndex}`, caption: String(pageIndex + 1), document: pdfDocument, pageIndex })) : []

  async function readPages() {
    if (!pdfDocument) return
    setMessage(null)
    setProgress({ done: 0, total: 0, key: 'tools.ai.preparing' })
    const worker = await modelRead.whenRead().then(() => createOcrWorker(language), () => null)
    if (!worker) {
      setProgress(null)
      setMessage({ file, key: 'tools.ocr.loadFailed' })
      return
    }
    try {
      const pages: { pageIndex: number; words: LayerWord[] }[] = []
      for (let pageIndex = 0; pageIndex < pdfDocument.numPages; pageIndex++) {
        setProgress({ done: pageIndex, total: pdfDocument.numPages, key: 'tools.progress.pages' })
        const page = await pdfDocument.getPage(pageIndex + 1)
        const existingText = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join('').trim()
        if (isTextPageSkipped && existingText.length >= TEXT_PAGE_CHARACTERS) continue
        const viewport = page.getViewport({ scale: READING_DPI / POINTS_PER_INCH })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        await page.render({ canvas, viewport, background: '#ffffff' }).promise
        page.cleanup()
        const { data } = await worker.recognize(canvas, {}, { blocks: true })
        canvas.width = 0
        const pointsPerPixel = POINTS_PER_INCH / READING_DPI
        const words: LayerWord[] = []
        for (const line of (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines))) {
          const { baseline } = line
          for (const word of line.words) {
            if (!word.text.trim() || word.confidence < LOWEST_WORD_CONFIDENCE) continue
            // The word sits on its line's baseline, which may slope a little on a scan.
            const baselineY = baseline.x1 === baseline.x0 ? word.bbox.y1 : baseline.y0 + ((baseline.y1 - baseline.y0) * (word.bbox.x0 - baseline.x0)) / (baseline.x1 - baseline.x0)
            words.push({ text: word.text, x: word.bbox.x0 * pointsPerPixel, baselineY: baselineY * pointsPerPixel, width: (word.bbox.x1 - word.bbox.x0) * pointsPerPixel, fontSize: Math.max(word.bbox.y1 - word.bbox.y0, 1) * pointsPerPixel })
          }
        }
        // Words of a line in visual order, left to right, as the text layer writes them.
        words.sort((first, second) => Math.round(first.baselineY / 3) - Math.round(second.baselineY / 3) || first.x - second.x)
        pages.push({ pageIndex, words })
      }
      if (pages.length === 0) {
        setMessage({ file, key: 'tools.ocr.allText' })
        return
      }
      if (pages.every((page) => page.words.length === 0)) {
        setMessage({ file, key: 'tools.ocr.noWords' })
        return
      }
      setProgress({ done: 0, total: 0, key: 'tools.progress.working' })
      const response = await runPdfTask({ type: 'text-layer-pdf', pdf: await file.arrayBuffer(), pages })
      if (response.status !== 'ok' || !response.pdf) {
        setMessage({ file, key: response.status === 'error' ? problemMessageKey(response.reason) : 'tools.ocr.failed' })
        return
      }
      onResult(pdfResultFile(response.pdf, `${baseNameOf(file.name)}-searchable.pdf`))
    } catch {
      setMessage({ file, key: 'tools.ocr.failed' })
    } finally {
      await worker.terminate()
      setProgress(null)
    }
  }

  return (
    <div id="ocr-pdf-tool" className="space-y-4">
      <p className="text-center text-sm text-ink-soft">{t('tools.ocr.hint')}</p>
      <div className="flex flex-wrap items-end justify-center gap-4 text-start">
        <OcrLanguageSelect language={language} onLanguageChange={setLanguage} />
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input id="ocr-skip-text-pages-checkbox" type="checkbox" checked={isTextPageSkipped} onChange={(event) => setIsTextPageSkipped(event.target.checked)} className="size-5" />
          {t('tools.ocr.skipTextPages')}
        </label>
        <button id="ocr-pdf-button" type="button" disabled={!pdfDocument || progress !== null} onClick={() => void readPages()} className="btn btn--primary press">
          {progress ? t('tools.working') : t('tools.ocr.button')}
        </button>
      </div>
      {!opened && <p className="text-center text-sm text-ink-soft">{t('tools.pdf.reading')}</p>}
      {opened && 'problem' in opened && <p id="pdf-problem" role="alert" className="text-center font-medium text-danger">{t(problemMessageKey(opened.problem))}</p>}
      {modelRead.download && <ModelDownloadBar download={modelRead.download} />}
      {progress && !modelRead.download && <ProgressBar id="tool-progress" done={progress.done} total={progress.total} label={t(progress.key, { done: progress.done + 1, total: progress.total })} />}
      <Notice id="tool-error" kind="error" role="alert" className="text-center font-medium text-danger" message={message?.file === file ? t(message.key) : ''} />
      <PdfThumbnailGrid id="ocr-pdf-grid" label={t('tools.grid.pagesLabel')} cards={cards} />
    </div>
  )
}

// Image to text: each chosen picture is read in turn; several pictures give one text with a heading per file.
export function ImageToText({ files }: ToolProps) {
  const { locale, t } = useT()
  const [language, setLanguage] = useState<OcrLanguage>(locale === 'ar' ? 'ara+eng' : 'eng')
  const [progress, setProgress] = useState<{ done: number; total: number; key: MessageKey } | null>(null)
  const [result, setResult] = useState<{ files: File[]; text: string } | null>(null)
  const [message, setMessage] = useState<{ files: File[]; key: MessageKey } | null>(null)
  const modelRead = useModelRead(files.length > 0 ? language : null, (onDownload) => downloadOcrFiles(language, onDownload))

  async function readImages() {
    setMessage(null)
    setResult(null)
    setProgress({ done: 0, total: 0, key: 'tools.ai.preparing' })
    const worker = await modelRead.whenRead().then(() => createOcrWorker(language), () => null)
    if (!worker) {
      setProgress(null)
      setMessage({ files, key: 'tools.ocr.loadFailed' })
      return
    }
    try {
      const texts: string[] = []
      for (const [position, file] of files.entries()) {
        setProgress({ done: position, total: files.length, key: 'tools.progress.images' })
        // Decoded first (HEIC, AVIF, TIFF), then drawn on a canvas, which tesseract reads.
        const picture = await decodeImage(file)
        const canvas = document.createElement('canvas')
        canvas.width = picture.width
        canvas.height = picture.height
        canvas.getContext('2d')?.drawImage(picture, 0, 0)
        picture.close()
        const { data } = await worker.recognize(canvas)
        canvas.width = 0
        texts.push(files.length > 1 ? `## ${file.name}\n\n${data.text.trim()}` : data.text.trim())
      }
      if (texts.every((text) => text.replace(/^## .*$/m, '').trim() === '')) setMessage({ files, key: 'tools.imageToText.noWords' })
      else setResult({ files, text: texts.join('\n\n') })
    } catch {
      setMessage({ files, key: 'tools.imageToText.failed' })
    } finally {
      await worker.terminate()
      setProgress(null)
    }
  }

  const baseName = files.length === 1 ? baseNameOf(files[0].name) : 'images'
  return (
    <div id="image-to-text-tool" className="space-y-4">
      <p className="text-center text-sm text-ink-soft">{t('tools.imageToText.hint')}</p>
      <div className="flex flex-wrap items-end justify-center gap-4 text-start">
        <OcrLanguageSelect language={language} onLanguageChange={setLanguage} />
        <button id="image-to-text-button" type="button" disabled={files.length === 0 || progress !== null} onClick={() => void readImages()} className="btn btn--primary press">
          {progress ? t('tools.working') : t('tools.imageToText.button')}
        </button>
      </div>
      {modelRead.download && <ModelDownloadBar download={modelRead.download} />}
      {progress && !modelRead.download && <ProgressBar id="tool-progress" done={progress.done} total={progress.total} label={t(progress.key, { done: progress.done + 1, total: progress.total })} />}
      <Notice id="tool-error" kind="error" role="alert" className="text-center font-medium text-danger" message={message?.files === files ? t(message.key) : ''} />
      {result?.files === files && (
        <TextResultPanel
          id="image-to-text-result"
          label={t('tools.imageToText.result')}
          text={result.text}
          downloads={[
            { id: 'txt', label: '.txt', fileName: `${baseName}-text.txt`, text: result.text, mimeType: 'text/plain;charset=utf-8' },
            { id: 'md', label: '.md', fileName: `${baseName}-text.md`, text: result.text, mimeType: 'text/markdown;charset=utf-8' },
          ]}
        />
      )}
    </div>
  )
}

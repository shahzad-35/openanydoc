import type { DelimiterChoice } from './parseCsv'
import { findHubOfTool, findLiveToolPage } from './tools/registry.ts'

export type Viewer = {
  id: 'csv' | 'text' | 'json' | 'excel' | 'word' | 'pdf' | 'powerpoint' | 'image' | 'epub'
  label: string
  extensions: string[]
  // The address of this format's own page (a drop zone for just this format), without the language: /csv-viewer is served at
  // /en/csv-viewer and /ar/csv-viewer. Only for formats that work. The open file keeps it.
  toolPath?: string
  // Set on a conversion page's viewer (findViewerByToolPath): the page converts the file instead of opening it.
  convertTo?: ConversionTarget
  // Set on a tool page's viewer (findViewerByToolPath): the page is that tool, not a viewer of one format.
  tool?: 'mask'
  // The format's main features, as keys translated in src/i18n/en.json and ar.json: the featureList of its pages' WebApplication
  // structured data (scripts/build-static-pages.mjs).
  featureKeys?: string[]
}

// The format pages' screenshots (public/screenshots/<name>-<locale>.webp, drawn by scripts/take-screenshots.mjs), keyed by viewer
// or by a page's own `screenshot.image`. The names say what the picture shows, for image search.
export const screenshotNames: Record<string, string> = {
  csv: 'csv-viewer-table-with-column-profile',
  'large-csv': 'large-csv-file-open-in-browser',
  excel: 'excel-viewer-workbook-with-sheet-tabs',
  json: 'json-viewer-text-and-tree-view',
  pdf: 'pdf-viewer-page-with-thumbnails',
  powerpoint: 'powerpoint-viewer-slide-with-thumbnails',
  text: 'text-editor-with-line-numbers',
  word: 'word-viewer-document-page',
  epub: 'epub-reader-book-with-contents',
  'jwt-decoder': 'jwt-decoder-header-payload-and-expiry',
  jsonpath: 'jsonpath-query-with-matching-values',
  'json-to-toon': 'json-to-toon-side-by-side',
  'json-schema': 'json-schema-generated-from-json',
  'json-to-typescript': 'json-to-typescript-interfaces',
  'json-escape': 'json-unescaped-string-as-tree',
  'base64-encode-decode': 'base64-encoded-text',
  'url-encode-decode': 'url-decoded-link',
  'jsonl-viewer': 'jsonl-lines-as-json-list',
  'json-repair': 'json-repair-preview-of-changes',
  'json-graph': 'json-graph-of-connected-boxes',
  'csv-to-sql': 'csv-to-sql-create-table-and-inserts',
  'csv-to-latex': 'csv-to-latex-tabular',
  'csv-to-fixed-width': 'csv-to-fixed-width-aligned-columns',
  'xml-to-csv': 'xml-to-csv-table',
  'sql-on-csv': 'sql-query-on-csv-result',
  'pivot-table': 'pivot-table-sum-by-region-and-product',
  'mask-data': 'masked-data-preview-with-tokens',
  'test-data-generator': 'test-data-generator-preview',
  'compare-csv': 'compare-csv-added-removed-changed-rows',
  'csv-validator': 'csv-validator-report-by-row',
  'fill-down': 'fill-down-blank-cells-filled',
  'split-column': 'split-column-preview',
  transpose: 'transposed-table',
  'word-mail-merge': 'mail-merge-one-document-per-row',
  'merge-pdf': 'merge-pdf-two-files-in-order',
  'compress-pdf': 'compress-pdf-size-before-and-after',
  'edit-pdf': 'edit-pdf-page-with-editing-tools',
  'pdf-to-word': 'pdf-to-word-converted-document',
  'json-formatter': 'json-formatter-formatted-json',
  'sign-pdf': 'sign-pdf-signature-options',
}

export function screenshotAddress(image: string, locale: string) {
  return `/screenshots/${screenshotNames[image]}-${locale}.webp`
}

export type ConversionTarget = 'csv' | 'xlsx' | 'json'

export const viewers: Viewer[] = [
  { id: 'csv', label: 'CSV', extensions: ['.csv', '.tsv', '.tab', '.parquet'], toolPath: '/csv-viewer', featureKeys: ['highlights.csv.open', 'highlights.csv.edit', 'highlights.csv.large'] },
  { id: 'text', label: 'TXT', extensions: ['.txt'], toolPath: '/txt-viewer', featureKeys: ['highlights.text.view', 'highlights.text.edit', 'highlights.text.endings'] },
  { id: 'json', label: 'JSON', extensions: ['.json', '.jsonl', '.ndjson', '.json5', '.geojson', '.yaml', '.yml'], toolPath: '/json-viewer', featureKeys: ['highlights.json.views', 'highlights.json.edit', 'highlights.json.errors'] },
  { id: 'excel', label: 'Excel', extensions: ['.xlsx', '.xls', '.xlsm', '.ods'], toolPath: '/excel-viewer', featureKeys: ['highlights.excel.open', 'highlights.excel.edit', 'highlights.excel.format'] },
  { id: 'word', label: 'Word', extensions: ['.docx', '.dotx', '.docm', '.odt'], toolPath: '/word-viewer', featureKeys: ['highlights.word.view', 'highlights.word.rtl', 'highlights.word.print'] },
  { id: 'pdf', label: 'PDF', extensions: ['.pdf'], toolPath: '/pdf-viewer', featureKeys: ['highlights.pdf.view', 'highlights.pdf.search', 'highlights.pdf.rtl'] },
  { id: 'image', label: 'Image', extensions: ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.bmp', '.heic', '.heif', '.tif', '.tiff', '.svg'], toolPath: '/image-viewer', featureKeys: ['highlights.image.view', 'highlights.image.metadata', 'highlights.image.formats'] },
  { id: 'epub', label: 'ePub', extensions: ['.epub'], toolPath: '/epub-viewer', featureKeys: ['highlights.epub.read', 'highlights.epub.notes', 'highlights.epub.rtl'] },
  { id: 'powerpoint', label: 'PowerPoint', extensions: ['.pptx', '.ppsx', '.potx', '.pptm'], toolPath: '/powerpoint-viewer', featureKeys: ['highlights.powerpoint.view', 'highlights.powerpoint.thumbnails', 'highlights.powerpoint.fullscreen'] },
]

// How the table viewer treats each kind of table file: .csv starts on auto-detect (real CSVs are often semicolon separated),
// .tsv and .tab are tab separated. Quotes are handled the same for all, as Excel and Google Sheets write them.
// `headerRow`: whether the first row is the header by default ('detect' checks how the rows look).
export type TableFormat = { label: string; defaultDelimiter: DelimiterChoice; headerRow: 'always' | 'detect'; mimeType: string }

const CSV_FORMAT: TableFormat = { label: 'CSV', defaultDelimiter: 'auto', headerRow: 'always', mimeType: 'text/csv' }
const TSV_FORMAT: TableFormat = { label: 'TSV', defaultDelimiter: '\t', headerRow: 'detect', mimeType: 'text/tab-separated-values' }

export function findTableFormat(fileName: string): TableFormat {
  const lowerCaseFileName = fileName.toLowerCase()
  if (lowerCaseFileName.endsWith('.tsv') || lowerCaseFileName.endsWith('.tab')) return TSV_FORMAT
  return CSV_FORMAT
}

export const supportedExtensions = viewers.flatMap((viewer) => viewer.extensions)

// The media type of each extension above, for the installed app's manifests (file_handlers and share_target, written by
// scripts/build-static-pages.mjs). The build stops if an extension is missing here.
export const mimeTypeByExtension: Record<string, string> = {
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.tab': 'text/tab-separated-values',
  '.parquet': 'application/vnd.apache.parquet',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.jsonl': 'application/jsonl',
  '.ndjson': 'application/x-ndjson',
  '.json5': 'application/json5',
  '.geojson': 'application/geo+json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.xlsm': 'application/vnd.ms-excel.sheet.macroenabled.12',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.dotx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  '.docm': 'application/vnd.ms-word.document.macroenabled.12',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.svg': 'image/svg+xml',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppsx': 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  '.potx': 'application/vnd.openxmlformats-officedocument.presentationml.template',
  '.pptm': 'application/vnd.ms-powerpoint.presentation.macroenabled.12',
  '.epub': 'application/epub+zip',
  // Not a viewer's format: the installed app opens it on the XML viewer page (its own file handler).
  '.xml': 'application/xml',
}

// Pages for one job of a live viewer (/json-formatter is the JSON viewer's page with its own words in src/content/tools/json-formatter.<locale>.json),
// served like a format page at /en/json-formatter and /ar/json-formatter. `extensions` narrows what their drop zone accepts.
// Only jobs the viewer really does. A page with `convertTo` is a converter: `viewerId` is the format it reads, and the file is
// converted as it is chosen (src/formats/conversion.ts) and the result opens in the viewer of its new format. A page with `tool`
// is a tool for several formats (/mask-data takes CSV, Excel and JSON): the file stays on the page; `viewerId` is the format of
// its breadcrumb and guide only.
export type LandingPage = { path: string; viewerId: Viewer['id']; extensions?: string[]; convertTo?: ConversionTarget; tool?: 'mask' }

export const landingPages: LandingPage[] = [
  { path: '/json-formatter', viewerId: 'json' },
  { path: '/json-validator', viewerId: 'json' },
  { path: '/json-escape', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-minify', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-sort', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-tree-viewer', viewerId: 'json' },
  { path: '/json-graph', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-compare', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-schema', viewerId: 'json', extensions: ['.json'] },
  { path: '/jsonpath', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-to-yaml', viewerId: 'json', extensions: ['.json'] },
  { path: '/yaml-to-json', viewerId: 'json', extensions: ['.yaml', '.yml'] },
  { path: '/json-to-xml', viewerId: 'json', extensions: ['.json'] },
  // XML is converted on the page (the browser's parser, conversion.ts) and opens in the JSON viewer.
  { path: '/xml-to-json', viewerId: 'json', extensions: ['.xml'], convertTo: 'json' },
  { path: '/json-to-typescript', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-to-python', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-to-go', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-to-java', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-to-csharp', viewerId: 'json', extensions: ['.json'] },
  { path: '/jsonl-viewer', viewerId: 'json', extensions: ['.jsonl', '.ndjson'] },
  { path: '/json5-viewer', viewerId: 'json', extensions: ['.json5'] },
  { path: '/geojson-viewer', viewerId: 'json', extensions: ['.geojson', '.json'] },
  { path: '/json-table-viewer', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-repair', viewerId: 'json', extensions: ['.json'] },
  { path: '/json-remove-empty', viewerId: 'json', extensions: ['.json'] },
  { path: '/open-json-from-url', viewerId: 'json' },
  { path: '/json-to-excel', viewerId: 'json', extensions: ['.json'], convertTo: 'xlsx' },
  { path: '/tsv-viewer', viewerId: 'csv', extensions: ['.tsv', '.tab'] },
  { path: '/large-csv-viewer', viewerId: 'csv' },
  { path: '/xls-viewer', viewerId: 'excel', extensions: ['.xls'] },
  // The Image viewer opened with its details panel showing (imagePageModes in ImageViewer.tsx).
  { path: '/image-metadata-viewer', viewerId: 'image' },
  // The Excel, Word and PowerPoint viewers opened on one panel (excelPageModes, wordPageModes and powerPointPageModes in the viewers).
  { path: '/excel-formula-list', viewerId: 'excel' },
  { path: '/search-excel', viewerId: 'excel' },
  { path: '/read-word-aloud', viewerId: 'word' },
  // Comments are read from Word files only (not .odt).
  { path: '/word-comments-viewer', viewerId: 'word', extensions: ['.docx', '.dotx', '.docm'] },
  { path: '/word-outline', viewerId: 'word' },
  { path: '/search-word', viewerId: 'word' },
  { path: '/read-pptx-aloud', viewerId: 'powerpoint' },
  { path: '/pptx-presenter-view', viewerId: 'powerpoint' },
  { path: '/excel-to-csv', viewerId: 'excel', convertTo: 'csv' },
  { path: '/csv-to-excel', viewerId: 'csv', convertTo: 'xlsx' },
  { path: '/excel-to-json', viewerId: 'excel', convertTo: 'json' },
  { path: '/csv-to-json', viewerId: 'csv', convertTo: 'json' },
  { path: '/json-to-csv', viewerId: 'json', extensions: ['.json'], convertTo: 'csv' },
  // Step 19: other formats read as a table (conversion.ts), and the CSV viewer opened on one job (csvPageModes in CsvViewer.tsx);
  // an Excel file on those pages is read as a table (its first sheet) and opens in the CSV viewer.
  { path: '/xml-to-csv', viewerId: 'csv', extensions: ['.xml'], convertTo: 'csv' },
  { path: '/yaml-to-csv', viewerId: 'csv', extensions: ['.yaml', '.yml'], convertTo: 'csv' },
  { path: '/html-table-to-csv', viewerId: 'csv', extensions: ['.html', '.htm'], convertTo: 'csv' },
  { path: '/sql-to-csv', viewerId: 'csv', extensions: ['.sql'], convertTo: 'csv' },
  { path: '/csv-validator', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab'] },
  { path: '/split-csv', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab'] },
  { path: '/sql-on-csv', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/pivot-table', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/chart-maker', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/remove-duplicates', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/transpose', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/change-case', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/parquet-viewer', viewerId: 'csv', extensions: ['.parquet'] },
  { path: '/column-profile', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/trim-spaces', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/fill-down', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/split-column', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/merge-columns', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/sort-csv', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  { path: '/csv-find-replace', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.xlsx', '.xls', '.xlsm', '.ods'], convertTo: 'csv' },
  // The text editor opened on one set of its tools (textPageModes in TextViewer.tsx).
  { path: '/text-case-converter', viewerId: 'text' },
  { path: '/sort-lines', viewerId: 'text' },
  { path: '/remove-duplicate-lines', viewerId: 'text' },
  { path: '/mask-data', viewerId: 'csv', extensions: ['.csv', '.tsv', '.tab', '.json', '.xlsx', '.xls', '.xlsm', '.ods', '.txt'], tool: 'mask' },
]


const LEGACY_FILE_VIEW_PATH = '/view'

// A file keeps the address of its format's own page (/csv-viewer, /txt-viewer, /json-viewer), so the address and a reload
// both make sense. Formats without a page of their own use /view-pdf while open.
export function getFileViewPath(fileName: string) {
  const viewer = findViewerForFileName(fileName)
  return viewer?.toolPath ?? `/view-${viewer?.id ?? 'file'}`
}

// Addresses that only exist while a file is open; a reload or Forward sends them home because the file lives in memory.
export function isFileViewPath(pathname: string) {
  return pathname === LEGACY_FILE_VIEW_PATH || viewers.some((viewer) => pathname === `/view-${viewer.id}`)
}

// The viewer of a format page or a landing page, as that page uses it: `toolPath` is the page's own address and `extensions` the
// ones its drop zone accepts.
// The page between Home and this page in its breadcrumb (shown on the page and in its BreadcrumbList data): a guide sits under the
// guides index, a landing page under its viewer's page (Home › JSON viewer › JSON formatter), a tool page under its hub
// (Home › PDF tools › Merge PDF). A tool for several formats (/mask-data) and every other page sit under Home only.
export function findBreadcrumbParent(address: string, isGuide: boolean): string | undefined {
  if (isGuide) return '/guides'
  const landingPage = landingPages.find((page) => page.path === address)
  if (landingPage) return landingPage.tool ? undefined : viewers.find((viewer) => viewer.id === landingPage.viewerId)?.toolPath
  // A tool with no viewer page of its own (Merge PDF) sits under its hub; a format's page under Home.
  const toolPage = findLiveToolPage(address)
  if (toolPage && !viewers.some((viewer) => viewer.toolPath === address)) return findHubOfTool(toolPage).path
  return undefined
}

export function findViewerByToolPath(pathname: string): Viewer | undefined {
  const formatViewer = viewers.find((viewer) => viewer.toolPath === pathname)
  if (formatViewer) return formatViewer
  const landingPage = landingPages.find((page) => page.path === pathname)
  const landingViewer = landingPage && viewers.find((viewer) => viewer.id === landingPage.viewerId)
  return (
    landingViewer && {
      ...landingViewer,
      toolPath: landingPage.path,
      extensions: landingPage.extensions ?? landingViewer.extensions,
      convertTo: landingPage.convertTo,
      tool: landingPage.tool,
    }
  )
}

export function findViewerForFileName(fileName: string) {
  const lowerCaseFileName = fileName.toLowerCase()
  return viewers.find((viewer) => viewer.extensions.some((extension) => lowerCaseFileName.endsWith(extension)))
}

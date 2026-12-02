// Reading an ePub (EPUB 2 and 3) without any reader library: the ZIP is unpacked with fflate, META-INF/container.xml points at the
// package (OPF) with the metadata, the manifest and the reading order (spine), and the contents come from the EPUB 3 nav document
// or the EPUB 2 toc.ncx. Every chapter's XHTML is parsed here and rewritten for the page: ids get a chapter prefix (a book's
// id="main" must not meet the site's), links between chapters point at those ids, pictures and fonts become blob: addresses (the
// site never fetches), and the book's CSS is collected with its url()s rewritten. The HTML that comes out is still untrusted: the
// viewer inserts it with insertDocumentHtml (src/formats/word/wordDocument.ts). closeEpubBook frees the blob: addresses.
import { unzipSync } from 'fflate'

export type EpubMetadata = { title: string; creators: string[]; language: string; publisher: string; date: string; description: string; identifier: string; subjects: string[]; rights: string }
export type EpubChapter = { index: number; path: string; html: string; isLinear: boolean }
export type EpubContentsItem = { label: string; targetId: string; level: number; chapterIndex: number }
export type EpubImage = { path: string; mediaType: string }
export type EpubBook = {
  metadata: EpubMetadata
  chapters: EpubChapter[]
  contents: EpubContentsItem[]
  // The page order of the book: 'rtl' for Arabic, Hebrew and Japanese books that turn pages to the left.
  direction: 'ltr' | 'rtl'
  isFixedLayout: boolean
  coverUrl: string | null
  cssText: string
  images: EpubImage[]
  // The unpacked files, for the exports (images as a ZIP) and the metadata editor.
  files: Record<string, Uint8Array>
  packagePath: string
  // Each blob: address made for a picture or font, with the file it holds (for the HTML export's pictures).
  pathByBlobUrl: Map<string, string>
}

// Why a book could not be read: protected by DRM, or not an ePub (or a damaged one).
export class EpubReadError extends Error {
  readonly reason: 'drm' | 'damaged'
  constructor(reason: 'drm' | 'damaged') {
    super(reason === 'drm' ? 'This book is protected by DRM' : 'This file is not a readable ePub')
    this.reason = reason
  }
}

// Font obfuscation (IDPF and Adobe) is listed in encryption.xml too, but it is not DRM: the book opens, those fonts are left out.
const FONT_OBFUSCATION_ALGORITHMS = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']
const RIGHT_TO_LEFT_LANGUAGES = /^(ar|he|fa|ur|ps|sd|ug|yi|dv|ckb)(-|$)/i
const OPF_NAMESPACE = 'http://www.idpf.org/2007/opf'
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'

const textDecoder = new TextDecoder()
const parseXml = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
const hasParseError = (parsed: Document) => parsed.getElementsByTagName('parsererror').length > 0
// Elements by local name, whatever prefix the file uses (dc:title, opf:meta, or none).
const elementsNamed = (root: Document | Element, localName: string) => Array.from(root.getElementsByTagNameNS('*', localName))
const textOf = (element: Element | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

// A path inside the book, from an address relative to the file it is written in ("../images/a%20b.png" from "OEBPS/text/c1.xhtml").
export function resolveBookPath(fromPath: string, address: string) {
  const resolved = new URL(address, `https://book.invalid/${fromPath}`)
  return { path: decodeURIComponent(resolved.pathname.slice(1)), fragment: decodeURIComponent(resolved.hash.slice(1)) }
}

const chapterIdPrefix = (chapterIndex: number) => `epub-c${chapterIndex}-`
export const chapterTopId = (chapterIndex: number) => `${chapterIdPrefix(chapterIndex)}top`

function readMetadata(packageDocument: Document): EpubMetadata {
  const metadataElement = elementsNamed(packageDocument, 'metadata')[0]
  const all = (name: string) => (metadataElement ? elementsNamed(metadataElement, name).map(textOf).filter(Boolean) : [])
  // A description is often HTML written as text; only its words are kept.
  const description = new DOMParser().parseFromString(all('description')[0] ?? '', 'text/html').body.textContent?.trim() ?? ''
  return {
    title: all('title')[0] ?? '',
    creators: all('creator'),
    language: all('language')[0] ?? '',
    publisher: all('publisher')[0] ?? '',
    date: all('date')[0] ?? '',
    description,
    identifier: all('identifier')[0] ?? '',
    subjects: all('subject'),
    rights: all('rights')[0] ?? '',
  }
}

// Refuses a book whose content is encrypted (store DRM): encryption.xml lists files with an algorithm other than font obfuscation.
function refuseProtectedBook(files: Record<string, Uint8Array>) {
  const encryptionXml = files['META-INF/encryption.xml']
  if (!encryptionXml) return []
  const obfuscatedFonts: string[] = []
  for (const encrypted of elementsNamed(parseXml(textDecoder.decode(encryptionXml)), 'EncryptedData')) {
    const algorithm = elementsNamed(encrypted, 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? ''
    const target = elementsNamed(encrypted, 'CipherReference')[0]?.getAttribute('URI') ?? ''
    if (!FONT_OBFUSCATION_ALGORITHMS.includes(algorithm)) throw new EpubReadError('drm')
    obfuscatedFonts.push(decodeURIComponent(target))
  }
  return obfuscatedFonts
}

type ManifestItem = { id: string; path: string; mediaType: string; properties: string[] }

export function readEpubBook(bytes: Uint8Array): EpubBook {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new EpubReadError('damaged')
  }
  const obfuscatedFonts = refuseProtectedBook(files)
  const containerXml = files['META-INF/container.xml']
  const packagePath = containerXml ? (elementsNamed(parseXml(textDecoder.decode(containerXml)), 'rootfile')[0]?.getAttribute('full-path') ?? '') : ''
  if (!packagePath || !files[packagePath]) throw new EpubReadError('damaged')
  const packageDocument = parseXml(textDecoder.decode(files[packagePath]))
  if (hasParseError(packageDocument)) throw new EpubReadError('damaged')

  const manifest = new Map<string, ManifestItem>()
  for (const item of elementsNamed(packageDocument, 'item')) {
    const path = resolveBookPath(packagePath, item.getAttribute('href') ?? '').path
    manifest.set(item.getAttribute('id') ?? path, { id: item.getAttribute('id') ?? '', path, mediaType: item.getAttribute('media-type') ?? '', properties: (item.getAttribute('properties') ?? '').split(/\s+/) })
  }
  const spineElement = elementsNamed(packageDocument, 'spine')[0]
  const spineItems = (spineElement ? elementsNamed(spineElement, 'itemref') : []).flatMap((itemRef) => {
    const item = manifest.get(itemRef.getAttribute('idref') ?? '')
    return item && files[item.path] && /html|xml/.test(item.mediaType) ? [{ item, isLinear: itemRef.getAttribute('linear') !== 'no' }] : []
  })
  if (spineItems.length === 0) throw new EpubReadError('damaged')

  const metadata = readMetadata(packageDocument)
  const metaElements = elementsNamed(packageDocument, 'meta')
  const metaProperty = (property: string) => textOf(metaElements.find((meta) => meta.getAttribute('property') === property))
  const isFixedLayout = metaProperty('rendition:layout') === 'pre-paginated'
  const pageDirection = spineElement?.getAttribute('page-progression-direction') ?? ''
  const direction = pageDirection === 'rtl' || (pageDirection !== 'ltr' && RIGHT_TO_LEFT_LANGUAGES.test(metadata.language)) ? 'rtl' : 'ltr'

  // Pictures and fonts as blob: addresses, made once per file and only when something uses them.
  const blobUrlByPath = new Map<string, string>()
  const mediaTypeByPath = new Map(Array.from(manifest.values(), (item) => [item.path, item.mediaType]))
  function blobUrlOf(path: string) {
    if (!files[path] || obfuscatedFonts.includes(path)) return null
    const mediaType = mediaTypeByPath.get(path) ?? ''
    if (!/^(image|font)\/|application\/(font|x-font|vnd\.ms-opentype)/.test(mediaType) && !/\.(png|jpe?g|gif|webp|svg|avif|ttf|otf|woff2?)$/i.test(path)) return null
    let blobUrl = blobUrlByPath.get(path)
    if (!blobUrl) {
      blobUrl = URL.createObjectURL(new Blob([files[path] as BlobPart], { type: mediaType }))
      blobUrlByPath.set(path, blobUrl)
    }
    return blobUrl
  }

  const chapterIndexByPath = new Map(spineItems.map(({ item }, index) => [item.path, index]))
  const cssParts = new Map<string, string>()
  const rewriteCss = (cssText: string, fromPath: string) =>
    cssText.replace(/@import[^;]*;/g, '').replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, _quote: string, address: string) => {
      if (/^(data|blob):/i.test(address)) return whole
      const blobUrl = blobUrlOf(resolveBookPath(fromPath, address).path)
      return blobUrl ? `url("${blobUrl}")` : 'none'
    })

  // A link inside the book, as the id of its target on the page; '' for anything else in the book (a picture, a missing file).
  function bookLinkTarget(fromPath: string, address: string) {
    const { path, fragment } = resolveBookPath(fromPath, address)
    const chapterIndex = chapterIndexByPath.get(path)
    if (chapterIndex === undefined) return ''
    return fragment ? `${chapterIdPrefix(chapterIndex)}${fragment}` : chapterTopId(chapterIndex)
  }

  const chapters = spineItems.map(({ item, isLinear }, index): EpubChapter => {
    const source = textDecoder.decode(files[item.path])
    let chapterDocument = new DOMParser().parseFromString(source, 'application/xhtml+xml')
    // A chapter that is not well-formed XML (some EPUB 2 books) is read as HTML instead.
    if (hasParseError(chapterDocument)) chapterDocument = new DOMParser().parseFromString(source, 'text/html')
    for (const link of Array.from(chapterDocument.querySelectorAll('link[href]'))) {
      const cssPath = resolveBookPath(item.path, link.getAttribute('href') ?? '').path
      if (/stylesheet/i.test(link.getAttribute('rel') ?? '') && files[cssPath] && !cssParts.has(cssPath)) cssParts.set(cssPath, rewriteCss(textDecoder.decode(files[cssPath]), cssPath))
    }
    chapterDocument.querySelectorAll('style').forEach((style, styleIndex) => cssParts.set(`${item.path}#${styleIndex}`, rewriteCss(style.textContent ?? '', item.path)))
    const body = chapterDocument.querySelector('body')
    if (!body) return { index, path: item.path, html: '', isLinear }
    for (const element of Array.from(body.querySelectorAll('*'))) {
      if (element.id) element.id = `${chapterIdPrefix(index)}${element.id}`
      const linkAddress = element.getAttribute('href') ?? element.getAttributeNS(XLINK_NAMESPACE, 'href')
      const isPicture = /^(img|image)$/i.test(element.localName)
      if (isPicture) {
        const pictureAddress = element.getAttribute('src') ?? linkAddress ?? ''
        const blobUrl = blobUrlOf(resolveBookPath(item.path, pictureAddress).path)
        element.removeAttribute('srcset')
        for (const name of ['src', 'href']) element.removeAttribute(name)
        element.removeAttributeNS(XLINK_NAMESPACE, 'href')
        if (blobUrl) element.setAttribute(element.localName.toLowerCase() === 'img' ? 'src' : 'href', blobUrl)
      } else if (linkAddress !== null && element.localName.toLowerCase() === 'a') {
        if (/^\s*(https?:|mailto:)/i.test(linkAddress)) continue
        element.removeAttribute('href')
        element.removeAttributeNS(XLINK_NAMESPACE, 'href')
        const targetId = bookLinkTarget(item.path, linkAddress)
        if (targetId) {
          element.setAttribute('href', `#${targetId}`)
          element.setAttribute('data-book-link', targetId)
        }
      } else if (/^(video|audio|source|track|iframe|object|embed)$/i.test(element.localName)) {
        element.remove()
      }
    }
    // Each chapter is a section that keeps the body's classes and language, so the book's CSS for body.x still applies to it.
    const section = chapterDocument.createElementNS('http://www.w3.org/1999/xhtml', 'section')
    section.setAttribute('class', `epub-chapter ${body.getAttribute('class') ?? ''}`.trim())
    section.setAttribute('id', chapterTopId(index))
    section.setAttribute('data-chapter', String(index))
    const language = body.getAttribute('xml:lang') ?? body.getAttribute('lang') ?? chapterDocument.documentElement.getAttribute('xml:lang') ?? chapterDocument.documentElement.getAttribute('lang')
    if (language) section.setAttribute('lang', language)
    const chapterDirection = body.getAttribute('dir') ?? chapterDocument.documentElement.getAttribute('dir')
    if (chapterDirection) section.setAttribute('dir', chapterDirection)
    section.append(...Array.from(body.childNodes))
    // XHTML elements serialize with end tags, so <a id="p5"/> becomes <a id="p5"></a> and parses the same way as HTML.
    return { index, path: item.path, html: new XMLSerializer().serializeToString(section), isLinear }
  })

  const contents = readNavContents(files, manifest, bookLinkTarget) ?? readNcxContents(files, manifest, spineElement, bookLinkTarget) ?? []
  const coverItem = Array.from(manifest.values()).find((item) => item.properties.includes('cover-image')) ?? manifest.get(metaElements.find((meta) => meta.getAttribute('name') === 'cover')?.getAttribute('content') ?? '')
  return {
    metadata,
    chapters,
    contents: contents.map((entry) => ({ ...entry, chapterIndex: Number(/^epub-c(\d+)-/.exec(entry.targetId)?.[1] ?? 0) })),
    direction,
    isFixedLayout,
    coverUrl: coverItem && /^image\//.test(coverItem.mediaType) ? blobUrlOf(coverItem.path) : null,
    cssText: Array.from(cssParts.values()).join('\n'),
    images: Array.from(manifest.values())
      .filter((item) => /^image\//.test(item.mediaType) && files[item.path])
      .map((item) => ({ path: item.path, mediaType: item.mediaType })),
    files,
    packagePath,
    pathByBlobUrl: new Map(Array.from(blobUrlByPath, ([path, blobUrl]) => [blobUrl, path])),
  }
}

type ContentsEntry = Omit<EpubContentsItem, 'chapterIndex'>
type LinkTarget = (fromPath: string, address: string) => string

// EPUB 3: the nav document's <nav epub:type="toc">, an ordered list of links that can nest.
function readNavContents(files: Record<string, Uint8Array>, manifest: Map<string, ManifestItem>, linkTarget: LinkTarget): ContentsEntry[] | null {
  const navItem = Array.from(manifest.values()).find((item) => item.properties.includes('nav'))
  if (!navItem || !files[navItem.path]) return null
  const navDocument = parseXml(textDecoder.decode(files[navItem.path]))
  const navElements = elementsNamed(navDocument, 'nav')
  const tocNav = navElements.find((nav) => /\btoc\b/.test(nav.getAttribute('epub:type') ?? nav.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '')) ?? navElements[0]
  if (!tocNav) return null
  const entries: ContentsEntry[] = []
  const walk = (list: Element, level: number) => {
    for (const listItem of Array.from(list.children).filter((child) => child.localName === 'li')) {
      const label = Array.from(listItem.children).find((child) => child.localName === 'a' || child.localName === 'span')
      const targetId = label?.localName === 'a' ? linkTarget(navItem.path, label.getAttribute('href') ?? '') : ''
      if (label && targetId) entries.push({ label: textOf(label), targetId, level })
      const nested = Array.from(listItem.children).find((child) => child.localName === 'ol')
      if (nested) walk(nested, level + 1)
    }
  }
  const topList = Array.from(tocNav.children).find((child) => child.localName === 'ol')
  if (topList) walk(topList, 1)
  return entries.length > 0 ? entries : null
}

// EPUB 2: toc.ncx, navPoints that can nest.
function readNcxContents(files: Record<string, Uint8Array>, manifest: Map<string, ManifestItem>, spineElement: Element | undefined, linkTarget: LinkTarget): ContentsEntry[] | null {
  const ncxItem = manifest.get(spineElement?.getAttribute('toc') ?? '') ?? Array.from(manifest.values()).find((item) => item.mediaType === 'application/x-dtbncx+xml')
  if (!ncxItem || !files[ncxItem.path]) return null
  const navMap = elementsNamed(parseXml(textDecoder.decode(files[ncxItem.path])), 'navMap')[0]
  if (!navMap) return null
  const entries: ContentsEntry[] = []
  const walk = (parent: Element, level: number) => {
    for (const navPoint of Array.from(parent.children).filter((child) => child.localName === 'navPoint')) {
      const label = textOf(elementsNamed(navPoint, 'text')[0])
      const content = Array.from(navPoint.children).find((child) => child.localName === 'content')
      const targetId = linkTarget(ncxItem.path, content?.getAttribute('src') ?? '')
      if (label && targetId) entries.push({ label, targetId, level })
      walk(navPoint, level + 1)
    }
  }
  walk(navMap, 1)
  return entries.length > 0 ? entries : null
}

export function closeEpubBook(book: EpubBook) {
  for (const blobUrl of book.pathByBlobUrl.keys()) URL.revokeObjectURL(blobUrl)
}

// The book's CSS for the page: `html` and `body` selectors are pointed at each chapter section (the chapter is the book's body here),
// and rules a browser can't parse are dropped. The result is scoped by documentCssSheet (wordDocument.ts).
// Font lists get the site's Arabic font before their generic family: a book names fonts it may not carry, and Arabic text would
// otherwise fall back to the system's decorative serif font.
export function chapterScopedCss(cssText: string) {
  const parsedSheet = new CSSStyleSheet()
  parsedSheet.replaceSync(cssText)
  return Array.from(parsedSheet.cssRules, (rule) => {
    if (!(rule instanceof CSSStyleRule)) return rule.cssText
    rule.selectorText = rule.selectorText.replace(/(^|[\s,>+~(])(html|body)(?![\w-])/gi, '$1:scope')
    if (rule.style.fontFamily && !rule.style.fontFamily.includes('IBM Plex Sans Arabic')) {
      const families = rule.style.fontFamily.split(',').map((family) => family.trim())
      const genericPosition = families.findIndex((family) => /^(serif|sans-serif|monospace|cursive|fantasy|system-ui)$/i.test(family))
      families.splice(genericPosition < 0 ? families.length : genericPosition, 0, '"IBM Plex Sans Arabic"')
      rule.style.fontFamily = families.join(', ')
    }
    return rule.cssText
  }).join('\n')
}

// ---------------------------------------------------------------- the metadata editor (/epub-metadata)

export type EditableMetadata = { title: string; author: string; language: string; publisher: string; description: string }

// The package with new metadata (and, optionally, a new cover picture), packed again: `mimetype` first and stored, as the
// standard asks, everything else compressed. Other files are kept byte for byte.
export async function writeEpubMetadata(bytes: Uint8Array, changes: EditableMetadata, cover: { bytes: Uint8Array<ArrayBuffer>; mediaType: string } | null) {
  const { zipSync } = await import('fflate')
  const files = unzipSync(bytes)
  refuseProtectedBook(files)
  const containerXml = files['META-INF/container.xml']
  const packagePath = containerXml ? (elementsNamed(parseXml(textDecoder.decode(containerXml)), 'rootfile')[0]?.getAttribute('full-path') ?? '') : ''
  if (!packagePath || !files[packagePath]) throw new EpubReadError('damaged')
  const packageDocument = parseXml(textDecoder.decode(files[packagePath]))
  const metadataElement = elementsNamed(packageDocument, 'metadata')[0]
  if (!metadataElement || hasParseError(packageDocument)) throw new EpubReadError('damaged')
  const DUBLIN_CORE = 'http://purl.org/dc/elements/1.1/'
  // The first element of a field gets the new value (an empty value removes it); a missing field is added.
  function setField(name: string, value: string) {
    const first = elementsNamed(metadataElement, name)[0]
    if (!value.trim()) {
      first?.remove()
      return
    }
    if (first) first.textContent = value.trim()
    else {
      const element = packageDocument.createElementNS(DUBLIN_CORE, `dc:${name}`)
      element.textContent = value.trim()
      metadataElement.append(element)
    }
  }
  setField('title', changes.title)
  setField('creator', changes.author)
  setField('language', changes.language)
  setField('publisher', changes.publisher)
  setField('description', changes.description)

  if (cover) {
    const items = elementsNamed(packageDocument, 'item')
    const metaCoverId = elementsNamed(metadataElement, 'meta').find((meta) => meta.getAttribute('name') === 'cover')?.getAttribute('content')
    let coverItem = items.find((item) => /\bcover-image\b/.test(item.getAttribute('properties') ?? '')) ?? items.find((item) => item.getAttribute('id') === metaCoverId)
    if (!coverItem) {
      coverItem = packageDocument.createElementNS(OPF_NAMESPACE, 'item')
      coverItem.setAttribute('id', 'cover-image-added')
      coverItem.setAttribute('href', cover.mediaType === 'image/png' ? 'cover-added.png' : 'cover-added.jpg')
      if ((packageDocument.documentElement.getAttribute('version') ?? '').startsWith('3')) coverItem.setAttribute('properties', 'cover-image')
      elementsNamed(packageDocument, 'manifest')[0]?.append(coverItem)
      const coverMeta = packageDocument.createElementNS(OPF_NAMESPACE, 'meta')
      coverMeta.setAttribute('name', 'cover')
      coverMeta.setAttribute('content', 'cover-image-added')
      metadataElement.append(coverMeta)
    }
    coverItem.setAttribute('media-type', cover.mediaType)
    files[resolveBookPath(packagePath, coverItem.getAttribute('href') ?? '').path] = cover.bytes
  }
  files[packagePath] = new TextEncoder().encode(new XMLSerializer().serializeToString(packageDocument))
  const { mimetype, ...otherFiles } = files
  return zipSync({ mimetype: [mimetype ?? new TextEncoder().encode('application/epub+zip'), { level: 0 }], ...otherFiles }, { level: 6 })
}

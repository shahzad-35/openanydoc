// Checks the built site (dist/) the way a search engine reads it, without a server: run `npm run build` first, then `npm run seo:check`.
// Per page: the title names the brand, exactly one canonical (absolute, www, equal to its sitemap address), hreflang en/ar/x-default
// present and reciprocal, every JSON-LD block parses, no noindex, exactly one <h1>. Site-wide: the sitemap lists every page once and
// nothing else. The 404 pages must be noindex. Exits 1 on any error.
import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'node-html-parser'

const SITE_ORIGIN = 'https://www.openanydoc.com'
const BRAND_NAME = 'OpenAnyDoc'
const distFolder = path.join(import.meta.dirname, '..', 'dist')
const notFoundPages = ['404.html', path.join('ar', '404.html')]

const errorsByKind = new Map()
function reportError(kind, detail) {
  if (!errorsByKind.has(kind)) errorsByKind.set(kind, [])
  errorsByKind.get(kind).push(detail)
}

if (!fs.existsSync(path.join(distFolder, 'sitemap.xml'))) {
  console.error('dist/sitemap.xml is missing: run `npm run build` first.')
  process.exit(1)
}

// Sitemap: address -> { hreflang -> address } from its xhtml:link alternates.
const sitemapXml = fs.readFileSync(path.join(distFolder, 'sitemap.xml'), 'utf8')
const sitemapAlternatesByAddress = new Map()
for (const urlBlock of sitemapXml.match(/<url>[\s\S]*?<\/url>/g) ?? []) {
  const address = urlBlock.match(/<loc>([^<]+)<\/loc>/)?.[1]
  if (!address) continue
  if (sitemapAlternatesByAddress.has(address)) reportError('sitemap: duplicate address', address)
  if (!address.startsWith(`${SITE_ORIGIN}/`)) reportError('sitemap: not absolute https www', address)
  if (address.endsWith('/')) reportError('sitemap: trailing slash or bare root', address)
  const alternates = Object.fromEntries([...urlBlock.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map(([, language, href]) => [language, href]))
  sitemapAlternatesByAddress.set(address, alternates)
}

// Every prerendered page: dist/<en|ar>/.../index.html, served at the address without index.html. dist/index.html is "/", which the
// Worker answers with a 301 to /en, so it is not a page of its own.
function findPageFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(folder, entry.name)
    if (entry.isDirectory()) return findPageFiles(entryPath)
    return entry.name === 'index.html' ? [entryPath] : []
  })
}
const pageFiles = ['en', 'ar'].flatMap((language) => findPageFiles(path.join(distFolder, language)))

const pageByAddress = new Map()
for (const pageFile of pageFiles) {
  const relativeFolder = path.relative(distFolder, path.dirname(pageFile)).split(path.sep).join('/')
  const address = `${SITE_ORIGIN}/${relativeFolder}`
  pageByAddress.set(address, parse(fs.readFileSync(pageFile, 'utf8')))
}

for (const [address, page] of pageByAddress) {
  const title = page.querySelector('title')?.text ?? ''
  if (!title.includes(BRAND_NAME)) reportError(`title without ${BRAND_NAME}`, `${address}  "${title}"`)

  const canonicals = page.querySelectorAll('link[rel="canonical"]').map((link) => link.getAttribute('href'))
  if (canonicals.length !== 1) reportError('not exactly one canonical', `${address} (${canonicals.length})`)
  else if (canonicals[0] !== address) reportError('canonical is not the page itself', `${address} -> ${canonicals[0]}`)
  if (!sitemapAlternatesByAddress.has(address)) reportError('page missing from the sitemap', address)

  const alternates = Object.fromEntries(page.querySelectorAll('link[rel="alternate"][hreflang]').map((link) => [link.getAttribute('hreflang'), link.getAttribute('href')]))
  const pageLanguage = address.slice(SITE_ORIGIN.length + 1, SITE_ORIGIN.length + 3)
  const otherLanguage = pageLanguage === 'en' ? 'ar' : 'en'
  if (!alternates.en || !alternates.ar || !alternates['x-default']) reportError('hreflang en/ar/x-default missing', address)
  else {
    if (alternates[pageLanguage] !== address) reportError('hreflang does not point to the page itself', `${address} -> ${alternates[pageLanguage]}`)
    if (alternates['x-default'] !== alternates.en) reportError('x-default is not the English page', address)
    const otherPage = pageByAddress.get(alternates[otherLanguage])
    const otherPageBacklink = otherPage?.querySelector(`link[rel="alternate"][hreflang="${pageLanguage}"]`)?.getAttribute('href')
    if (otherPageBacklink !== address) reportError('hreflang not reciprocal', `${address} <-> ${alternates[otherLanguage]}`)
    const sitemapAlternates = sitemapAlternatesByAddress.get(address)
    if (sitemapAlternates && ['en', 'ar', 'x-default'].some((language) => sitemapAlternates[language] !== alternates[language])) reportError('hreflang differs from the sitemap', address)
  }

  for (const jsonLdBlock of page.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      JSON.parse(jsonLdBlock.text)
    } catch (parseError) {
      reportError('JSON-LD does not parse', `${address}: ${parseError.message}`)
    }
  }
  if (page.querySelectorAll('script[type="application/ld+json"]').length === 0) reportError('no JSON-LD', address)

  if (/noindex/i.test(page.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '')) reportError('noindex on a page', address)

  const headingCount = page.querySelectorAll('h1').length
  if (headingCount !== 1) reportError('not exactly one <h1>', `${address} (${headingCount})`)
}

for (const sitemapAddress of sitemapAlternatesByAddress.keys()) {
  if (!pageByAddress.has(sitemapAddress)) reportError('sitemap address has no built page', sitemapAddress)
}

for (const notFoundPage of notFoundPages) {
  const page = parse(fs.readFileSync(path.join(distFolder, notFoundPage), 'utf8'))
  if (!/noindex/i.test(page.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '')) reportError('404 page without noindex', notFoundPage)
}

const errorCount = [...errorsByKind.values()].reduce((total, details) => total + details.length, 0)
console.log(`Checked ${pageByAddress.size} pages, ${sitemapAlternatesByAddress.size} sitemap addresses and ${notFoundPages.length} 404 pages.`)
if (errorCount === 0) {
  console.log('No SEO errors.')
  process.exit(0)
}
for (const [kind, details] of errorsByKind) {
  console.log(`\n${kind}: ${details.length}`)
  for (const detail of details.slice(0, 10)) console.log(`  ${detail}`)
  if (details.length > 10) console.log(`  … and ${details.length - 10} more`)
}
console.log(`\n${errorCount} SEO error(s).`)
process.exit(1)

// Runs after `vite build` and the server build of src/entry-server.tsx (into dist-ssr, deleted at the end). Writes every page in
// English and Arabic with real markup in <div id="root">: the home, format, About, Privacy and Terms pages are React's own render
// (the browser takes it over with hydrateRoot), the changelog is written by hand below. Plus sitemap.xml and robots.txt. The React page in src/pages/ChangelogPage.tsx shows the same words and structure and takes over
// in the browser: keep the two in step. "New" badges are not written here on purpose: whether a format is new depends on the
// visitor's date, so it is decided in the browser and never frozen into this HTML.
//
// Run with Node 22.6 or newer (`--experimental-strip-types` reads src/viewers.ts as it is).

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { faqItems } from '../src/content.ts'
import { guidePages } from '../src/guides.ts'
import { CONTACT_EMAIL, infoPages } from '../src/legalContent.ts'
import { BREADCRUMB_CHEVRON_PATH, CHECK_ICON_PATH, MOON_ICON_PATH, SEARCH_ICON_PATH, SOCIAL_ICON_PATHS, breadcrumbClasses, headerRowBreak, changelogClasses, changelogIds, footerClasses, legalFooterLinks, navClasses, searchBoxFormats, themeToggleClasses } from '../src/pages/changelogMarkup.ts'
import { ALL_PROFILE_URLS, AUTHOR_NAME, REPOSITORY_URL, SITE_DESCRIPTION, SITE_NAME, SOCIAL_PROFILES, X_HANDLE, SITE_ORIGIN, getShareImage, guideAddresses, setToolPageWords, openGraphLocales, pageSeo } from '../src/seo.ts'
import { findBreadcrumbParent, findViewerByToolPath, landingPages, mimeTypeByExtension, screenshotAddress, viewers } from '../src/viewers.ts'
import { ALL_TOOLS_PATH, findLiveHub, findLiveToolPage, hubs, liveHubs, liveTools, toolContent, toolPath } from '../src/tools/registry.ts'
const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const distFolder = path.join(projectRoot, 'dist')
const serverBuildFolder = path.join(projectRoot, 'dist-ssr')
const { renderPage } = await import(path.join(serverBuildFolder, 'entry-server.js'))
const readJson = (relativePath) => JSON.parse(fs.readFileSync(path.join(projectRoot, relativePath), 'utf8'))

const messages = { en: readJson('src/i18n/en.json'), ar: readJson('src/i18n/ar.json') }
const changelog = readJson('src/data/changelog.json')
const locales = ['en', 'ar']
// Every tool page's words (the browser fetches only the page shown).
for (const locale of locales) for (const tool of liveTools) setToolPageWords(locale, tool.slug, JSON.parse(fs.readFileSync(path.join(projectRoot, 'src/content/tools', `${tool.slug}.${locale}.json`), 'utf8')))

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const translate = (locale, key, values = {}) => messages[locale][key].replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder)
const formatDate = (isoDate, locale) => new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${isoDate}T00:00:00Z`))
const otherLocale = (locale) => (locale === 'en' ? 'ar' : 'en')
// The address of a page in a language: '/csv-viewer' in Arabic is '/ar/csv-viewer', the home page is '/ar'.
const localizePath = (locale, address) => (address === '/' ? `/${locale}` : `/${locale}${address}`)
const viewerById = new Map(viewers.map((viewer) => [viewer.id, viewer]))

// The header's closed search box as src/components/SiteNav.tsx draws it on the changelog page; React adds the results panel. The 404
// pages have no app script to open a search panel, so there the same box is a link to the list of all tools.
function renderChangelogNav(locale, { linkToAllTools = false } = {}) {
  const label = escapeHtml(translate(locale, 'search.label'))
  // The classes hold "&" (arbitrary variants), which React writes as &amp;.
  const n = Object.fromEntries(Object.entries(navClasses).map(([part, classes]) => [part, escapeHtml(classes)]))
  const formatBlocks = searchBoxFormats.map((format) => `<span class="nav-icon nav-icon-${format}"></span>`).join('')
  const boxContent =
    `<svg aria-hidden="true" viewBox="0 0 24 24" class="${n.searchIcon}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${SEARCH_ICON_PATH}"></path></svg>` +
    `<span class="${n.searchLabel}">${escapeHtml(translate(locale, 'search.button'))}</span><span class="${n.searchFormats}" aria-hidden="true">${formatBlocks}</span>`
  const searchBox = linkToAllTools
    ? `<a id="site-search-button" href="${localizePath(locale, '/all-tools')}" class="${n.searchButton.replace('cursor-text ', '')}">${boxContent}</a>`
    : `<button id="site-search-button" type="button" class="${n.searchButton}" aria-haspopup="dialog" aria-expanded="false">${boxContent}</button>`
  return `<nav id="site-nav" aria-label="${label}" class="${n.nav}">${searchBox}</nav>`
}

// The header's language link and theme button (src/components/ThemeToggle.tsx). On the changelog React redraws the button with its
// icon; the 404 pages load no app code, so they draw a moon and a sun (CSS shows the one for the theme) and public/theme-toggle.js
// switches the theme and the button's label.
function renderHeaderControls(locale, languageLinkAddress, { withThemeIcons = false } = {}) {
  const t = (key) => escapeHtml(translate(locale, key))
  const other = otherLocale(locale)
  const c = changelogClasses
  const sunRays = Array.from({ length: 8 }, (_, rayIndex) => {
    const angle = (rayIndex * Math.PI) / 4
    const point = (radius) => `${(12 + radius * Math.cos(angle)).toFixed(2)} ${(12 + radius * Math.sin(angle)).toFixed(2)}`
    return `M${point(8)}L${point(11.5)}`
  }).join('')
  const icon = (className, content) => `<svg aria-hidden="true" viewBox="0 0 24 24" class="${className}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${content}</svg>`
  const icons = withThemeIcons
    ? icon(themeToggleClasses.moonIcon, `<path d="${MOON_ICON_PATH}"></path>`) + icon(themeToggleClasses.sunIcon, `<circle cx="12" cy="12" r="5"></circle><path d="${sunRays}"></path>`)
    : `<svg aria-hidden="true" viewBox="0 0 24 24" class="${themeToggleClasses.icon}" fill="none"></svg>`
  const labels = withThemeIcons ? ` data-label-dark="${t('theme.toDark')}" data-label-light="${t('theme.toLight')}"` : ''
  return (
    `<div class="${c.headerControls}"><p><a id="${changelogIds.languageLink}" href="${languageLinkAddress}" hreflang="${other}" lang="${other}" class="${c.languageLink}">${t('changelog.otherLanguage')}</a></p>` +
    `<button id="theme-toggle" type="button" aria-label="${t('theme.toDark')}"${labels} class="${themeToggleClasses.button}">${icons}</button></div>`
  )
}

// The site footer as src/components/SiteFooter.tsx draws it on the changelog page, without the format glyphs and the "New" badges
// (the changelog page is not hydrated, so React redraws the footer with them as soon as it loads).
function renderChangelogFooter(locale) {
  const t = (key, values) => escapeHtml(translate(locale, key, values))
  const f = footerClasses
  const link = (id, address, label) => `<a id="${id}" href="${localizePath(locale, address)}" class="${f.link}">${label}</a>`
  const item = (content) => `<li class="${f.item}">${content}</li>`
  const moreItems =
    [ALL_TOOLS_PATH, '/data-tools', '/pdf-tools', '/image-tools', '/video-tools', '/office-tools', '/ai-tools', '/guides'].map((address) => item(link(`footer-link-${address.slice(1)}`, address, escapeHtml(pageSeo[locale][address].linkText)))).join('') +
    item(link('footer-link-all-types', '/', t('footer.allTypes')))
  const legalItems =
    legalFooterLinks.map((entry) => item(link(entry.id, entry.path, t(entry.labelKey)))).join('') +
    item(`<a id="footer-link-contact" href="mailto:${CONTACT_EMAIL}" class="${f.link}">${t('footer.contact')}</a>`)
  const socialItems = SOCIAL_PROFILES.map(
    (profile) =>
      `<li><a id="footer-link-${profile.id}" href="${profile.url}" rel="me noopener" aria-label="${t('footer.socialProfile', { name: profile.name })}" class="${f.socialLink}">` +
      `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="${SOCIAL_ICON_PATHS[profile.id]}"></path></svg></a></li>`,
  ).join('')
  // The wordmark with the brand mark, as src/components/KitIcon.tsx draws it.
  const wordmark = '<span dir="ltr" class="wordmark"><img src="/favicon.svg" alt="OpenAnyDoc" width="34" height="34" class="wordmark-mark"><span aria-hidden="true">open<span class="text-accent">any</span>doc</span></span>'
  const column = (id, headingKey, items, className) => `<nav id="${id}" aria-label="${t(headingKey)}"${className ? ` class="${className}"` : ''}><h2 class="${f.heading}">${t(headingKey)}</h2><ul class="${f.list}">${items}</ul></nav>`
  return (
    `<footer id="site-footer" class="${f.footer}"><div class="${f.inner}"><div class="${f.columns}">` +
    `<div class="${f.brand}"><p class="${f.brandMark}">${wordmark}</p><p class="${f.brandText}">${t('footer.text')}</p>` +
    `<p class="${f.openSource}"><a id="footer-link-github" href="${REPOSITORY_URL}" target="_blank" rel="noopener" class="${f.link}">${t('footer.openSource')}</a></p>` +
    `<nav id="footer-social" aria-label="${t('footer.follow')}"><ul class="${f.socialList}">${socialItems}</ul></nav></div>` +
    column('footer-more', 'about.moreFileTools', moreItems) +
    column('footer-legal', 'footer.legal', legalItems) +
    `</div><div class="${f.bottom}"><p id="footer-disclaimer" class="${f.disclaimer}">${t('legal.disclaimer')}</p></div></div></footer>`
  )
}

function renderChangelogBody(locale) {
  const t = (key, values) => escapeHtml(translate(locale, key, values))
  const c = changelogClasses
  const entries = changelog
    .map((entry) => {
      const items = entry.items
        .map(
          (itemKey) =>
            `<li class="${c.item}"><svg aria-hidden="true" viewBox="0 0 24 24" class="${c.checkIcon}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="${CHECK_ICON_PATH}"></path></svg><span>${t(itemKey)}</span></li>`,
        )
        .join('')
      const links = entry.formats
        .map((viewerId) => {
          const viewer = viewerById.get(viewerId)
          return `<span class="inline-flex items-center"><a id="${changelogIds.tryFormat(entry.version, viewerId)}" href="${localizePath(locale, viewer.toolPath)}" class="${c.formatLink}">${t('viewer.name', { format: viewer.label })}</a></span>`
        })
        .join('')
      const toolLinks = (entry.tools ?? [])
        .map((slug) => liveTools.find((tool) => tool.slug === slug))
        .filter(Boolean)
        .map((tool) => `<span class="inline-flex items-center"><a id="${changelogIds.tryFormat(entry.version, tool.slug)}" href="${localizePath(locale, toolPath(tool))}" class="${c.formatLink}">${escapeHtml(tool.name?.[locale] ?? tool.slug)}</a></span>`)
        .join('')
      return (
        `<li id="${changelogIds.release(entry.version)}" data-file-type="${entry.formats[0] ?? 'tools'}" class="${c.entry}"><span aria-hidden="true" class="${c.dot}"></span><article class="${c.card}">` +
        `<p class="${c.meta}"><span class="${c.versionPill}">${t('changelog.version', { version: entry.version })}</span><time datetime="${entry.date}">${escapeHtml(formatDate(entry.date, locale))}</time></p>` +
        `<h2 id="${changelogIds.releaseTitle(entry.version)}" class="${c.entryTitle}">${t(entry.title)}</h2><ul class="${c.items}">${items}</ul>` +
        `<p class="${c.tryIt}"><span class="${c.tryItLabel}">${t('changelog.tryIt')}</span>${links}${toolLinks}</p></article></li>`
      )
    })
    .join('')
  const other = otherLocale(locale)
  return (
    `<div id="${changelogIds.page}" class="${c.page}">` +
    `<header id="${changelogIds.header}" class="${c.header}"><p><a id="${changelogIds.brandLink}" href="/${locale}" class="${c.brandLink}"><span dir="ltr" class="wordmark"><img src="/favicon.svg" alt="OpenAnyDoc" width="34" height="34" class="wordmark-mark"><span aria-hidden="true">open<span class="text-accent">any</span>doc</span></span></a></p><span aria-hidden="true" class="${headerRowBreak}"></span>${renderChangelogNav(locale)}` +
    `${renderHeaderControls(locale, `/${other}/changelog`)}</header>` +
    `<main id="${changelogIds.main}" class="${c.main}"><div class="${c.intro}">` +
    `<nav id="breadcrumb" aria-label="${t('breadcrumb.label')}" class="${breadcrumbClasses.nav}"><ol class="${breadcrumbClasses.list}"><li class="${breadcrumbClasses.item}"><a id="breadcrumb-link-home" href="/${locale}" class="${breadcrumbClasses.link}">${t('breadcrumb.home')}</a><svg aria-hidden="true" viewBox="0 0 24 24" class="${breadcrumbClasses.separator}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${BREADCRUMB_CHEVRON_PATH}"></path></svg></li><li class="${breadcrumbClasses.item}"><span aria-current="page" class="${breadcrumbClasses.current}">${t('breadcrumb.changelog')}</span></li></ol></nav>` +
    `<h1 id="${changelogIds.heading}" class="${c.heading}">${t('changelog.heading')}</h1><p id="${changelogIds.intro}" class="${c.introText}">${t('changelog.intro')}</p></div>` +
    `<ol id="${changelogIds.timeline}" class="${c.timeline}">${entries}</ol><a id="${changelogIds.backLink}" href="/${locale}" class="${c.backLink}">${t('changelog.home')}</a></main>${renderChangelogFooter(locale)}</div>`
  )
}

// What a search result shows: a title of at most 60 characters (65 is the hard stop) and a description of 150 to 160.
// Tool pages (viewers, landing pages, converters) follow Step 17C: main phrase first, title up to 60, description 120 to 155, and an
// answer sentence under the H1. Other pages keep the earlier rule (title up to 65, description 150 to 160).
function checkSearchSnippet(label, title, description, toolPageAnswer) {
  const isToolPage = toolPageAnswer !== undefined
  const [maxTitle, minDescription, maxDescription] = isToolPage ? [60, 120, 155] : [65, 150, 160]
  if (title.length > maxTitle) throw new Error(`${label}: the title is ${title.length} characters (keep it at ${maxTitle} or fewer).`)
  // Every tool page names the brand, so a search for the brand finds its pages.
  if (isToolPage && !title.endsWith(` | ${SITE_NAME}`)) throw new Error(`${label}: a tool page title must end with " | ${SITE_NAME}".`)
  if (!title.includes(SITE_NAME)) throw new Error(`${label}: the title must name ${SITE_NAME}.`)
  if (description.length < minDescription || description.length > maxDescription) throw new Error(`${label}: the description is ${description.length} characters (it must be ${minDescription} to ${maxDescription}).`)
  if (isToolPage && !toolPageAnswer) throw new Error(`${label}: a tool page needs its answer sentence (answer in src/seo.ts).`)
}

// Canonical, language alternates and the share tags (Open Graph, X/Twitter) of a page; `address` is the page without its language.
// src/pages/HomePage.tsx (usePageHead) sets the same tags when the page changes in the browser: keep the two in step.
function renderHeadTags(locale, address, title, description) {
  const pageUrl = `${SITE_ORIGIN}${localizePath(locale, address)}`
  const shareImage = getShareImage(locale, address)
  const imageUrl = `${SITE_ORIGIN}${shareImage.path}`
  return [
    `<link rel="canonical" href="${pageUrl}" />`,
    ...locales.map((alternate) => `<link rel="alternate" hreflang="${alternate}" href="${SITE_ORIGIN}${localizePath(alternate, address)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}${localizePath('en', address)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${pageUrl}" />`,
    `<meta property="og:image" content="${imageUrl}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtml(shareImage.alt)}" />`,
    `<meta property="og:locale" content="${openGraphLocales[locale]}" />`,
    `<meta property="og:locale:alternate" content="${openGraphLocales[otherLocale(locale)]}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:site" content="${X_HANDLE}" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${imageUrl}" />`,
  ].join('\n    ')
}

const indexHtml = fs.readFileSync(path.join(distFolder, 'index.html'), 'utf8')
const assetNames = fs.readdirSync(path.join(distFolder, 'assets'))
function findAsset(pattern) {
  const name = assetNames.find((candidate) => pattern.test(candidate))
  if (!name) throw new Error(`No file in dist/assets matches ${pattern}.`)
  return `/assets/${name}`
}
// The fonts seen first on a page are fetched right away instead of after the stylesheet: the wordmark and headings (Fredoka 700 and
// 500, Baloo Bhaijaan 2 700 in Arabic) and the body text (Nunito Sans 400, IBM Plex Sans Arabic 400 and 700). Arabic pages also fetch
// Nunito Sans 400 for the Latin words in Arabic sentences (drawn first in the wider system font, they re-wrapped a paragraph when it
// arrived) and their language file (src/i18n/ar.json, loaded by main.tsx before the first render).
const preloadedFonts = {
  en: [/^fredoka-latin-700-normal-[\w-]+\.woff2$/, /^fredoka-latin-500-normal-[\w-]+\.woff2$/, /^nunito-sans-latin-400-normal-[\w-]+\.woff2$/].map(findAsset),
  ar: [/^ibm-plex-sans-arabic-arabic-400-normal-[\w-]+\.woff2$/, /^ibm-plex-sans-arabic-arabic-700-normal-[\w-]+\.woff2$/, /^baloo-bhaijaan-2-arabic-700-normal-[\w-]+\.woff2$/, /^nunito-sans-latin-400-normal-[\w-]+\.woff2$/].map(findAsset),
}
const fontPreloadTag = (asset) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${asset}" />`
const preloadTags = {
  en: preloadedFonts.en.map(fontPreloadTag).join('\n    '),
  ar: [`<link rel="modulepreload" crossorigin href="${findAsset(/^ar-[\w-]+\.js$/)}" />`, ...preloadedFonts.ar.map(fontPreloadTag)].join('\n    '),
}

// The theme script is inline in index.html (no render-blocking request) and so is the stylesheet (17 KB gzipped: one round trip
// less before the first paint); the Content-Security-Policy allows exactly those two by their hashes. The same fonts go into Link
// headers, so Cloudflare's Early Hints can announce them before the HTML.
const sha256 = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
const inlineThemeScript = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1]
if (!inlineThemeScript) throw new Error('index.html has no inline theme script to allow in the Content-Security-Policy.')
const stylesheetTag = /<link rel="stylesheet"[^>]*href="(\/assets\/index-[\w-]+\.css)"[^>]*>/.exec(indexHtml)
if (!stylesheetTag) throw new Error('dist/index.html has no stylesheet link to inline.')
const stylesheetText = fs.readFileSync(path.join(distFolder, stylesheetTag[1]), 'utf8')
const headersFile = path.join(distFolder, '_headers')
const earlyHintHeader = (locale) => `  Link: ${preloadedFonts[locale].map((asset) => `<${asset}>; rel=preload; as=font; crossorigin`).join(', ')}`
fs.writeFileSync(
  headersFile,
  fs.readFileSync(headersFile, 'utf8').replace("script-src 'self'", `script-src 'self' ${sha256(inlineThemeScript)}`).replace("style-src 'self'", `style-src 'self' ${sha256(stylesheetText)}`) +
    locales.map((locale) => `\n/${locale}\n${earlyHintHeader(locale)}\n\n/${locale}/*\n${earlyHintHeader(locale)}\n`).join(''),
)

// dist/index.html in a language. Only "/" needs /locale-redirect.js (it goes to /en on the development server); a page with a language skips that
// render-blocking request.
function pageShell(locale, { keepLocaleRedirect = false } = {}) {
  const page = indexHtml
    .replace(/<html lang="en">/, `<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`)
    .replace(stylesheetTag[0], () => `<style>${stylesheetText}</style>`)
    .replace('</head>', `  <link rel="manifest" href="/manifest.${locale}.webmanifest" />\n  </head>`)
  if (keepLocaleRedirect) return page
  return page.replace('<script src="/locale-redirect.js"></script>', preloadTags[locale])
}

// The installable app (src/pwa.ts, src/sw.ts), one manifest per language so the installed app starts in it. Every format of
// src/viewers.ts opens from the desktop (file_handlers, Chrome and Edge) and can be shared to the app on Android (share_target);
// the service worker answers the share, and both land on the home page, which sends the file to its viewer.
const extensionsWithoutMimeType = viewers.flatMap((viewer) => viewer.extensions).filter((extension) => !mimeTypeByExtension[extension])
if (extensionsWithoutMimeType.length) throw new Error(`mimeTypeByExtension in src/viewers.ts has no media type for ${extensionsWithoutMimeType.join(', ')}.`)
function acceptedFileTypes(extensions) {
  const accepted = {}
  for (const extension of extensions) (accepted[mimeTypeByExtension[extension]] ??= []).push(extension)
  return accepted
}
for (const locale of locales) {
  const manifest = {
    id: `/${locale}`,
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: translate(locale, 'footer.text'),
    lang: locale,
    dir: locale === 'ar' ? 'rtl' : 'ltr',
    start_url: `/${locale}`,
    scope: '/',
    display: 'standalone',
    theme_color: '#eef3fb',
    background_color: '#eef3fb',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    // XML has no viewer, so the home page would refuse it: it opens on the XML viewer page, which takes the launched file.
    file_handlers: [...viewers.map((viewer) => ({ action: `/${locale}`, name: viewer.label, accept: acceptedFileTypes(viewer.extensions) })), { action: `/${locale}/xml-viewer`, name: 'XML', accept: acceptedFileTypes(['.xml']) }],
    share_target: {
      action: `/${locale}/share`,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { files: [{ name: 'file', accept: [...new Set(viewers.flatMap((viewer) => viewer.extensions.map((extension) => mimeTypeByExtension[extension]))), ...viewers.flatMap((viewer) => viewer.extensions)] }] },
    },
  }
  fs.writeFileSync(path.join(distFolder, `manifest.${locale}.webmanifest`), `${JSON.stringify(manifest, null, 2)}\n`)
}

// A real "not found" page in each language: Cloudflare serves the nearest 404.html with status 404 (wrangler.jsonc). It is static
// (no app script), so the browser does not redraw it as the home page, and it tells search engines not to index it.
function renderNotFoundPage(locale) {
  const t = (key, values) => escapeHtml(translate(locale, key, values))
  const c = changelogClasses
  const other = otherLocale(locale)
  const viewerLinks = viewers
    .filter((viewer) => viewer.toolPath)
    .map((viewer) => `<li><a id="not-found-link-${viewer.id}" href="${localizePath(locale, viewer.toolPath)}" class="${c.formatLink}">${t('viewer.name', { format: viewer.label })}</a></li>`)
    .join('')
  const body =
    `<div id="not-found-page" class="${c.page}">` +
    `<header id="${changelogIds.header}" class="${c.header}"><p><a id="${changelogIds.brandLink}" href="/${locale}" class="${c.brandLink}"><span dir="ltr" class="wordmark"><img src="/favicon.svg" alt="OpenAnyDoc" width="34" height="34" class="wordmark-mark"><span aria-hidden="true">open<span class="text-accent">any</span>doc</span></span></a></p><span aria-hidden="true" class="${headerRowBreak}"></span>${renderChangelogNav(locale, { linkToAllTools: true })}` +
    `${renderHeaderControls(locale, `/${other}`, { withThemeIcons: true })}</header>` +
    `<main id="main" class="${c.main}"><div class="${c.intro}"><h1 id="page-heading" class="${c.heading}">${t('notFound.heading')}</h1><p id="page-intro" class="${c.introText}">${t('notFound.text')}</p></div>` +
    `<ul id="not-found-links" class="mt-8 flex flex-wrap gap-3">${viewerLinks}</ul><a id="not-found-home-link" href="/${locale}" class="${c.backLink}">${t('changelog.home')}</a></main>${renderChangelogFooter(locale)}</div>`
  return pageShell(locale)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${t('notFound.title')}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${t('notFound.text')}$2`)
    .replace('</head>', '  <meta name="robots" content="noindex" />\n  </head>')
    .replace(/\s*<script type="module"[^>]*><\/script>/, '')
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div><script src="/theme-toggle.js"></script>`)
}
fs.writeFileSync(path.join(distFolder, '404.html'), renderNotFoundPage('en'))
fs.mkdirSync(path.join(distFolder, 'ar'), { recursive: true })
fs.writeFileSync(path.join(distFolder, 'ar', '404.html'), renderNotFoundPage('ar'))

// The site's entities, named once by @id so every page's data points at the same organisation and website.
const organizationId = `${SITE_ORIGIN}/#organization`
const websiteId = `${SITE_ORIGIN}/#website`
// The site is presented as the brand only (no person): every guide's author and the About page's subject is the Organization.
// A page's last content change is known only after every page is rendered (src/data/pageDates.json, below), so its JSON-LD carries
// this mark, followed by a floor date for guides (their `updated`), and the dates are filled in once they are known.
const PAGE_DATE_MARK = '__PAGE_DATE__'
// A guide's author, linking to the About page in the guide's own language.
const guideAuthor = (locale) => ({ '@type': 'Organization', '@id': organizationId, name: AUTHOR_NAME, url: `${SITE_ORIGIN}/${locale}/about` })

// The day each page's content last changed (the sitemap's lastmod, worked out at the end of this script); read here too, so a
// guide's Article dateModified is never older than its lastmod.
const pageDatesFile = path.join(projectRoot, 'src', 'data', 'pageDates.json')
const storedPageDates = fs.existsSync(pageDatesFile) ? JSON.parse(fs.readFileSync(pageDatesFile, 'utf8')) : {}

const jsonLdScript = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`

function changelogBreadcrumb(locale) {
  return jsonLdScript({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: translate(locale, 'breadcrumb.home'), item: `${SITE_ORIGIN}${localizePath(locale, '/')}` },
      { '@type': 'ListItem', position: 2, name: translate(locale, 'breadcrumb.changelog'), item: `${SITE_ORIGIN}${localizePath(locale, '/changelog')}` },
    ],
  })
}

for (const locale of locales) {
  checkSearchSnippet(`${locale} changelog`, translate(locale, 'changelog.title'), translate(locale, 'changelog.description'))
  const title = translate(locale, 'changelog.title')
  const description = translate(locale, 'changelog.description')
  const page = pageShell(locale)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${escapeHtml(description)}$2`)
    .replace('</head>', `  ${renderHeadTags(locale, '/changelog', title, description)}\n    ${changelogBreadcrumb(locale)}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${renderChangelogBody(locale)}</div>`)
  if (!page.includes('id="main"')) throw new Error(`Could not write the ${locale} changelog: dist/index.html has a different shape than expected.`)
  const pageFolder = path.join(distFolder, locale, 'changelog')
  fs.mkdirSync(pageFolder, { recursive: true })
  fs.writeFileSync(path.join(pageFolder, 'index.html'), page)
}

// ---------------------------------------------------------------- home and format pages: real <head> for search and sharing


// `address` is the page without its language ('/' or '/csv-viewer'); the page is written once per language. `rootMarkup` is React's
// render of the page, or empty for an address the browser draws by itself.
function renderSeoPage(locale, address, rootMarkup, shellOptions) {
  const seo = pageSeo[locale][address]
  const pageUrl = `${SITE_ORIGIN}${localizePath(locale, address)}`
  const viewer = findViewerByToolPath(address)
  const parentAddress = findBreadcrumbParent(address, Boolean(guidePages.en[address]))
  const toolPage = findLiveToolPage(address)
  const content = toolPage && toolContent[locale][toolPage.slug]
  const structuredData = []
  if (address === '/') {
    structuredData.push(
      { '@context': 'https://schema.org', '@type': 'WebSite', '@id': websiteId, name: SITE_NAME, alternateName: ['Open Any Doc', 'openanydoc', 'OpenAnyDoc.com', 'openanydoc.com'], url: `${SITE_ORIGIN}/`, inLanguage: locale, description: SITE_DESCRIPTION[locale], publisher: { '@id': organizationId } },
      {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': organizationId,
        name: SITE_NAME,
        description: SITE_DESCRIPTION[locale],
        url: SITE_ORIGIN,
        logo: `${SITE_ORIGIN}/logo.png`,
        email: CONTACT_EMAIL,
        contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: CONTACT_EMAIL, availableLanguage: ['en', 'ar'] },
        foundingDate: '2026-10',
        sameAs: ALL_PROFILE_URLS,
      },
      // The product as a whole; its features are the tools it links to, by their page names.
      {
        '@context': 'https://schema.org',
        '@type': ['SoftwareApplication', 'WebApplication'],
        name: SITE_NAME,
        url: pageUrl,
        inLanguage: locale,
        description: SITE_DESCRIPTION[locale],
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any (web browser)',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: [...new Set([...viewers.filter((tool) => tool.toolPath).map((tool) => tool.toolPath), ...landingPages.map((page) => page.path), ...liveTools.map(toolPath)])].map((toolAddress) => pageSeo[locale][toolAddress].linkText),
        publisher: { '@id': organizationId },
      },
    )
  }
  // The guides index lists every published guide, in the order it shows them.
  if (address === '/guides') {
    // In the order of guideAddresses (the /guides index and the header search use it), not the order guides.ts lists them.
    const publishedGuides = guideAddresses.filter((guideAddress) => guidePages[locale][guideAddress]?.published).map((guideAddress) => [guideAddress, guidePages[locale][guideAddress]])
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: seo.heading,
      url: pageUrl,
      inLanguage: locale,
      description: seo.description,
      isPartOf: { '@id': websiteId },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: publishedGuides.map(([guideAddress], index) => ({ '@type': 'ListItem', position: index + 1, name: pageSeo[locale][guideAddress].heading, url: `${SITE_ORIGIN}${localizePath(locale, guideAddress)}` })),
      },
    })
  }
  // The About page is the author's page; a guide is an article with its author and dates (the byline InfoPage draws).
  if (address === '/about') {
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      name: seo.title,
      description: seo.description,
      url: pageUrl,
      inLanguage: locale,
      mainEntity: { '@id': organizationId },
      about: { '@id': organizationId },
      isPartOf: { '@id': websiteId },
    })
  }
  const guidePage = guidePages[locale][address]
  if (guidePage?.published) {
    const shareImage = getShareImage(locale, address)
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: seo.heading,
      description: seo.description,
      image: `${SITE_ORIGIN}${shareImage.path}`,
      datePublished: `${guidePage.published}T00:00:00+00:00`,
      dateModified: `${PAGE_DATE_MARK}${guidePage.updated ?? guidePage.published}`,
      author: guideAuthor(locale),
      publisher: { '@type': 'Organization', '@id': organizationId, name: SITE_NAME, logo: { '@type': 'ImageObject', url: `${SITE_ORIGIN}/logo.png` } },
      mainEntityOfPage: pageUrl,
      isPartOf: { '@id': websiteId },
      inLanguage: locale,
    })
  }
  // Every tool page (src/pages/ToolPage.tsx): its application. The feature list holds true features only: a format's features from
  // src/viewers.ts (a landing page adds its own name first); a tool without a viewer has none. No ratings.
  if (toolPage) {
    const viewerFeatures = viewer?.featureKeys && !viewer.tool ? [...(landingPages.some((page) => page.path === address) ? [seo.linkText] : []), ...viewer.featureKeys.map((key) => translate(locale, key))] : undefined
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': ['SoftwareApplication', 'WebApplication'],
      name: `${SITE_NAME} ${seo.linkText}`,
      url: pageUrl,
      inLanguage: locale,
      description: seo.description,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any (web browser)',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      ...(viewerFeatures && { featureList: viewerFeatures }),
      ...(content.screenshot && { screenshot: `${SITE_ORIGIN}${screenshotAddress(content.screenshot.image ?? viewer.id, locale)}` }),
      dateModified: PAGE_DATE_MARK,
      isPartOf: { '@id': websiteId },
      publisher: { '@id': organizationId },
    })
    // The page's screen video (FormatGuide draws it under the tool), served from this site.
    if (content.video) {
      const videoAddress = `${SITE_ORIGIN}/videos/${content.video.file}`
      structuredData.push({
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: content.video.title,
        description: content.video.description,
        thumbnailUrl: `${videoAddress}.webp`,
        uploadDate: content.video.uploadDate,
        duration: content.video.duration,
        contentUrl: `${videoAddress}.mp4`,
        inLanguage: locale,
        transcript: content.video.transcript.join(' '),
        publisher: { '@id': organizationId },
        ...(content.video.youtubeUrl && { sameAs: content.video.youtubeUrl }),
      })
    }
  }
  // A hub page lists its live tools (/all-tools lists every live tool), in the order the page shows them.
  const hub = findLiveHub(address)
  if (hub || address === ALL_TOOLS_PATH) {
    const listedTools = (hub ? [hub] : liveHubs).flatMap((listedHub) => listedHub.groups.flatMap((group) => liveTools.filter((tool) => tool.category === listedHub.category && tool.group === group)))
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: seo.heading,
      url: pageUrl,
      inLanguage: locale,
      description: seo.description,
      isPartOf: { '@id': websiteId },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: listedTools.map((tool, index) => ({ '@type': 'ListItem', position: index + 1, name: pageSeo[locale][toolPath(tool)].linkText, url: `${SITE_ORIGIN}${localizePath(locale, toolPath(tool))}` })),
      },
    })
  }
  // The questions published as data are exactly the ones the page shows: the home page's, this format's own, or this tool's.
  const questions = address === '/' ? faqItems[locale] : (content?.faq ?? [])
  // Voice search (Step 17L): a question as someone would say it, and an answer whose first sentence stands alone (no bare "Yes.").
  for (const { question, answer } of questions) {
    const firstSentence = answer.split(/(?<=[.!?؟])(?:\s|$)/)[0]
    if (!/[?؟]$/.test(question) || firstSentence.trim().split(/\s+/).length < 4) {
      throw new Error(`${locale} ${address}: FAQ answer "${question}" must open with a complete sentence and its question must end with a question mark (voice search, Step 17L).`)
    }
  }
  if (questions.length > 0) {
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: questions.map((item) => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })),
    })
  }
  if (address !== '/') {
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        // The same trail and names as the breadcrumb on the page (PageBreadcrumb in src/components/SiteFooter.tsx).
        { name: translate(locale, 'breadcrumb.home'), item: `${SITE_ORIGIN}${localizePath(locale, '/')}` },
        ...(parentAddress ? [{ name: pageSeo[locale][parentAddress].linkText ?? pageSeo[locale][parentAddress].heading, item: `${SITE_ORIGIN}${localizePath(locale, parentAddress)}` }] : []),
        { name: seo.linkText ?? seo.heading, item: pageUrl },
      ].map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, ...crumb })),
    })
  }
  const head = [renderHeadTags(locale, address, seo.title, seo.description), ...structuredData.map(jsonLdScript)].join('\n    ')
  checkSearchSnippet(`${locale} ${address}`, seo.title, seo.description, toolPage ? (seo.answer ?? '') : undefined)
  return pageShell(locale, shellOptions)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(seo.title)}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${escapeHtml(seo.description)}$2`)
    .replace('</head>', `  ${head}\n  </head>`)
    // A function, so a "$" in the markup is never read as a replacement pattern.
    .replace('<div id="root"></div>', () => (rootMarkup ? `<div id="root" data-prerendered>${rootMarkup}</div>` : '<div id="root"></div>'))
}

// A hub with no live tool yet is not a page (its words may already be written).
const seoAddresses = Object.keys(pageSeo.en).filter((address) => !hubs.some((hub) => hub.path === address) || findLiveHub(address))
for (const hub of liveHubs) if (!pageSeo.en[hub.path]) throw new Error(`The hub ${hub.path} has live tools but no words in src/seo.ts.`)
const seoTitles = locales.flatMap((locale) => seoAddresses.map((address) => pageSeo[locale][address].title))
if (new Set(seoTitles).size !== seoTitles.length) throw new Error('Two pages have the same title: every page needs its own.')
// What a reader sees of a page: its title, description and the text of its <main> without the breadcrumb. Tags and attributes are
// left out, so a new class or asset name is not a content change, and neither is shared chrome (a new tool page adds a footer link
// everywhere; renaming a viewer changes its landing pages' breadcrumbs).
function hashPageContent(seo, rootMarkup) {
  const mainMarkup = (rootMarkup.match(/<main[\s\S]*<\/main>/)?.[0] ?? rootMarkup).replace(/<nav id="breadcrumb"[\s\S]*?<\/nav>/, '')
  const mainText = mainMarkup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return createHash('sha1').update(`${seo.title}\n${seo.description}\n${mainText}`).digest('hex')
}
const pageContentHashes = new Map()
for (const locale of locales) {
  for (const address of seoAddresses) {
    const pageFolder = path.join(distFolder, localizePath(locale, address))
    fs.mkdirSync(pageFolder, { recursive: true })
    const rootMarkup = await renderPage(locale, address)
    pageContentHashes.set(localizePath(locale, address), hashPageContent(pageSeo[locale][address], rootMarkup))
    fs.writeFileSync(path.join(pageFolder, 'index.html'), renderSeoPage(locale, address, rootMarkup))
  }
}
// "/" has no language of its own: the Worker answers it with a 301 to /en (/locale-redirect.js does the same on the development
// server). Its HTML is the English home page's head
// pointing at /en (indexHtml was read before any page was written). Its root stays empty because the host also serves this file
// for unknown addresses, which the browser draws by itself.
fs.writeFileSync(path.join(distFolder, 'index.html'), renderSeoPage('en', '/', '', { keepLocaleRedirect: true }))

// The date of the last commit that touched a page's source files: the starting <lastmod> of a page new to src/data/pageDates.json,
// and the changelog's.
// The Cloudflare build may clone only the newest commit (a shallow clone, where every file looks changed that day) or have no
// git at all; then every page gets the newest release date from the changelog instead.
const newestChangeDate = changelog[0].date
const hasFullGitHistory = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'false'
  } catch {
    return false
  }
})()
function lastChangeDate(sourceFiles) {
  if (!hasFullGitHistory) return newestChangeDate
  const commitDate = execFileSync('git', ['log', '-1', '--format=%cs', '--', ...sourceFiles], { cwd: projectRoot, encoding: 'utf8' }).trim()
  return commitDate || newestChangeDate
}
function pageSourceFiles(address) {
  if (address === '/') return ['src/seo.ts', 'src/content.ts', 'src/pages/HomePage.tsx', 'src/components/AboutSections.tsx']
  if (infoPages.en[address]) return ['src/seo.ts', 'src/legalContent.ts', 'src/pages/InfoPage.tsx']
  if (guidePages.en[address]) return ['src/seo.ts', 'src/guides.ts', 'src/pages/InfoPage.tsx']
  const toolPage = findLiveToolPage(address)
  if (toolPage) return [`src/content/tools/${toolPage.slug}.en.json`, `src/content/tools/${toolPage.slug}.ar.json`, 'src/pages/ToolPage.tsx', 'src/tools/registry.ts']
  return ['src/seo.ts', 'src/pages/HubPage.tsx', 'src/tools/registry.ts']
}
const changelogLastChange = lastChangeDate(['src/data/changelog.json', 'src/pages/ChangelogPage.tsx'])

// The day each page's content last changed, kept with its content hash in src/data/pageDates.json; commit that file with the
// change. A page whose hash differs from the stored one gets today's date; a page new to the file starts from its git date. So a
// copy edit in a shared file (src/seo.ts) moves only the pages whose words changed, and a shallow clone keeps the real dates.
const today = new Date().toISOString().slice(0, 10)
const pageDates = {}
const pagesWithNewDate = []
for (const locale of locales) {
  for (const address of seoAddresses) {
    const localizedAddress = localizePath(locale, address)
    const hash = pageContentHashes.get(localizedAddress)
    const stored = storedPageDates[localizedAddress]
    if (stored?.hash === hash) {
      pageDates[localizedAddress] = stored
      continue
    }
    pageDates[localizedAddress] = { hash, date: stored ? today : lastChangeDate(pageSourceFiles(address)) }
    pagesWithNewDate.push(localizedAddress)
  }
}
for (const [localizedAddress, { date }] of Object.entries(pageDates)) {
  const pageFile = path.join(distFolder, localizedAddress, 'index.html')
  const page = fs.readFileSync(pageFile, 'utf8')
  if (!page.includes(PAGE_DATE_MARK)) continue
  const datedPage = page.replace(new RegExp(`${PAGE_DATE_MARK}(\\d{4}-\\d{2}-\\d{2})?`, 'g'), (mark, floorDate = '') => `${[floorDate, date].sort().at(-1)}T00:00:00+00:00`)
  fs.writeFileSync(pageFile, datedPage)
}
if (pagesWithNewDate.length > 0) {
  fs.writeFileSync(pageDatesFile, `${JSON.stringify(pageDates, null, 2)}\n`)
  console.log(`New lastmod for ${pagesWithNewDate.length} page(s), saved in src/data/pageDates.json (commit it): ${pagesWithNewDate.join(', ')}`)
}

// Only pages that work as a page: no /view-* addresses (they exist only for a file open in one visitor's browser).
const changelogAlternates = [
  ...locales.map((locale) => `<xhtml:link rel="alternate" hreflang="${locale}" href="${SITE_ORIGIN}/${locale}/changelog"/>`),
  `<xhtml:link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/en/changelog"/>`,
].join('')
const pageAlternates = (address) =>
  [...locales.map((locale) => `<xhtml:link rel="alternate" hreflang="${locale}" href="${SITE_ORIGIN}${localizePath(locale, address)}"/>`), `<xhtml:link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}${localizePath('en', address)}"/>`].join('')
const sitemapEntries = [
  ...locales.flatMap((locale) =>
    seoAddresses.map((address) => `<url><loc>${SITE_ORIGIN}${localizePath(locale, address)}</loc><lastmod>${pageDates[localizePath(locale, address)].date}</lastmod>${pageAlternates(address)}</url>`),
  ),
  ...locales.map((locale) => `<url><loc>${SITE_ORIGIN}/${locale}/changelog</loc><lastmod>${changelogLastChange}</lastmod>${changelogAlternates}</url>`),
]
fs.writeFileSync(
  path.join(distFolder, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${sitemapEntries.join('\n')}\n</urlset>\n`,
)
// Search engines, AI search and answer engines, the fetchers a person triggers from an AI chat, and training crawlers are all
// allowed (owner's choice, 2026-11-30, DECISIONS.md). Each is named so the choice is explicit; `*` covers everyone else.
const allowedCrawlers = ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'ChatGPT-User', 'Claude-User', 'Perplexity-User', 'GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', '*']
fs.writeFileSync(path.join(distFolder, 'robots.txt'), `${allowedCrawlers.map((crawler) => `User-agent: ${crawler}\nAllow: /\n`).join('\n')}\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`)
// llms-full.txt lists every page by hand, so a new page must be added there too (it was missed twice); llms.txt is the short version.
const llmsText = fs.readFileSync(path.join(projectRoot, 'public', 'llms-full.txt'), 'utf8')
const pagesMissingFromLlms = sitemapEntries.map((entry) => /<loc>([^<]+)<\/loc>/.exec(entry)[1]).filter((address) => !llmsText.includes(`(${address})`))
if (pagesMissingFromLlms.length) throw new Error(`public/llms-full.txt has no link to ${pagesMissingFromLlms.join(', ')}.`)
// pdf.js reads these from the site itself, only when a PDF needs them: character maps (CJK), the 14 standard fonts, image
// decoders (JPEG 2000, JBIG2), colour profiles and annotation icons. QuickJS (PDF JavaScript) is left out: scripting is off.
const pdfjsFolder = path.join(projectRoot, 'node_modules', 'pdfjs-dist')
for (const [from, to] of [['cmaps', 'cmaps'], ['standard_fonts', 'standard_fonts'], ['iccs', 'iccs'], ['wasm', 'wasm'], [path.join('web', 'images'), path.join('web', 'images')]]) {
  fs.cpSync(path.join(pdfjsFolder, from), path.join(distFolder, 'pdfjs', to), { recursive: true, filter: (source) => !/quickjs/i.test(path.basename(source)) })
}
// OCR PDF's tesseract.js worker and its WebAssembly cores (the browser gets one by its SIMD support), and the image tools'
// onnxruntime WebAssembly (gzipped), read from the site itself on first use; the language data and the models are in
// public/models/ (DECISIONS.md, Batch 6 and 2026-12-02). /models/* is cached for good, so each folder is named by its package's
// version, and the tools must ask for that folder.
const packageVersion = (packageName) => JSON.parse(fs.readFileSync(path.join(projectRoot, 'node_modules', packageName, 'package.json'), 'utf8')).version
const modelsFolder = path.join(distFolder, 'models')
const requireModelFolderInSource = (sourcePath, folderName) => {
  if (!fs.readFileSync(path.join(projectRoot, sourcePath), 'utf8').includes(`/models/${folderName}/`)) throw new Error(`${sourcePath} must read /models/${folderName}/ (a package was upgraded).`)
}
const tesseractFolder = `tesseract.js-${packageVersion('tesseract.js')}`
const tesseractCoreFolder = `tesseract.js-core-${packageVersion('tesseract.js-core')}`
const onnxRuntimeFolder = `onnxruntime-web-${packageVersion('onnxruntime-web')}`
for (const folderName of [tesseractFolder, tesseractCoreFolder]) requireModelFolderInSource('src/tools/pdf/OcrPdf.tsx', folderName)
requireModelFolderInSource('src/tools/image/ImageAiTools.tsx', onnxRuntimeFolder)
for (const folderName of [tesseractFolder, tesseractCoreFolder, onnxRuntimeFolder]) fs.mkdirSync(path.join(modelsFolder, folderName), { recursive: true })
fs.copyFileSync(path.join(projectRoot, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js'), path.join(modelsFolder, tesseractFolder, 'worker.min.js'))
for (const coreName of fs.readdirSync(path.join(projectRoot, 'node_modules', 'tesseract.js-core')).filter((name) => name.endsWith('lstm.wasm.js'))) {
  fs.copyFileSync(path.join(projectRoot, 'node_modules', 'tesseract.js-core', coreName), path.join(modelsFolder, tesseractCoreFolder, coreName))
}
const onnxRuntimeWasm = fs.readFileSync(path.join(projectRoot, 'node_modules', 'onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.wasm'))
fs.writeFileSync(path.join(modelsFolder, onnxRuntimeFolder, 'ort-wasm-simd-threaded.wasm.gz'), gzipSync(onnxRuntimeWasm, { level: 9 }))
// A model named with a hash (name.<8 hex>.ext) must still have that content: a changed model needs a new name.
for (const modelPath of fs.readdirSync(path.join(projectRoot, 'public', 'models'), { recursive: true })) {
  const nameHash = /\.([0-9a-f]{8})\./.exec(path.basename(modelPath))?.[1]
  if (!nameHash) continue
  const contentHash = createHash('sha256').update(fs.readFileSync(path.join(projectRoot, 'public', 'models', modelPath))).digest('hex').slice(0, 8)
  if (contentHash !== nameHash) throw new Error(`public/models/${modelPath} changed: rename it to the hash of its content (${contentHash}) and update the tool that reads it.`)
}
fs.rmSync(serverBuildFolder, { recursive: true, force: true })
console.log(`Wrote ${seoAddresses.length * locales.length} prerendered pages, ${locales.length} changelog pages, sitemap.xml (lastmod from src/data/pageDates.json) and robots.txt into dist/`)

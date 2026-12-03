// Draws the pictures the format and tool pages show (public/screenshots/<name>-<locale>.webp, named in src/viewers.ts, 1200 x 750): each viewer with a small synthetic
// file (the large CSV page: 120,000 rows), and each tool in `toolShots` with its own sample, in English and Arabic, light theme. Run after `npm run build` (it serves dist/) with Chrome and cwebp installed
// (`brew install webp`); commit the files (Cloudflare has no Chrome). Set CHROME_PATH if Chrome is not in its usual macOS place.

import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as XLSX from 'xlsx'
import { screenshotAddress } from '../src/viewers.ts'

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const distFolder = path.join(projectRoot, 'dist')
const outputFolder = path.join(projectRoot, 'public/screenshots')
const chromePath = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const scratchFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshots-'))
const WIDTH = 1200
const HEIGHT = 750

// ---------------------------------------------------------------- synthetic files, one per viewer and language

// The large CSV page shows a file of 120,000 rows, the size its speed claim was measured with.
const largeCsvText = (header, cities, statuses) =>
  [header, ...Array.from({ length: 120_000 }, (_, index) => `${100001 + index},${cities[index % cities.length]},${(10 + ((index * 37) % 4990)).toFixed(2)},${statuses[index % statuses.length]}`)].join('\n') + '\n'

const sampleFiles = {
  en: {
    csv: ['orders.csv', 'order_id,customer,city,amount,status\n1001,Northwind Ltd,Riyadh,1250.00,paid\n1002,Acme Trading,Jeddah,310.50,pending\n1003,Globex,Dammam,980.00,paid\n1004,Initech,Riyadh,45.90,refunded\n1005,Umbrella Co,Mecca,2210.00,paid\n'],
    json: ['products.json', JSON.stringify({ store: 'Northwind', updated: '2026-10-22', products: [{ id: 1, name: 'Notebook', price: 12.5, tags: ['paper', 'office'], inStock: true }, { id: 2, name: 'Pen set', price: 7.25, tags: ['office'], inStock: false }, { id: 3, name: 'Desk lamp', price: 39.9, tags: ['light'], inStock: true }] }, null, 2)],
    text: ['notes.txt', 'Release notes\n\n- Opened the quarterly export without Excel.\n- Fixed the Arabic encoding in the customer list.\n- Shared the filtered rows with the finance team.\n\nNext: compare the two exports and keep the diff.\n'],
    // Word and PowerPoint samples are the synthetic files scripts/generate-test-files.mjs writes into test-files/ (run it first).
    word: ['report.docx', 'test-files/word-rich.docx'],
    powerpoint: ['review.pptx', 'test-files/powerpoint-rich.pptx'],
    pdf: ['report.pdf', 'src/samples/report-3-pages.pdf'],
    epub: ['lighthouse-notebook.epub', 'src/samples/lighthouse-notebook.epub'],
    'large-csv': ['orders-120000.csv', largeCsvText('order_id,city,amount,status', ['Riyadh', 'Jeddah', 'Dammam', 'Mecca'], ['paid', 'pending', 'refunded'])],
    excel: ['budget.xlsx', [['Item', 'Qty', 'Unit price', 'Total'], ['Desks', 4, 320, { t: 'n', f: 'B2*C2', v: 1280 }], ['Chairs', 8, 95, { t: 'n', f: 'B3*C3', v: 760 }], ['Monitors', 6, 210, { t: 'n', f: 'B4*C4', v: 1260 }], ['Total', '', '', { t: 'n', f: 'SUM(D2:D4)', v: 3300 }]]],
  },
  ar: {
    csv: ['الطلبات.csv', 'رقم الطلب,العميل,المدينة,المبلغ,الحالة\n1001,شركة الشمال,الرياض,1250.00,مدفوع\n1002,أكمي للتجارة,جدة,310.50,قيد الانتظار\n1003,جلوبكس,الدمام,980.00,مدفوع\n1004,إنيتك,الرياض,45.90,مسترد\n1005,شركة المظلة,مكة,2210.00,مدفوع\n'],
    json: ['المنتجات.json', JSON.stringify({ store: 'الشمال', updated: '2026-10-22', products: [{ id: 1, name: 'دفتر', price: 12.5, tags: ['ورق', 'مكتب'], inStock: true }, { id: 2, name: 'طقم أقلام', price: 7.25, tags: ['مكتب'], inStock: false }, { id: 3, name: 'مصباح مكتب', price: 39.9, tags: ['إضاءة'], inStock: true }] }, null, 2)],
    text: ['ملاحظات.txt', 'ملاحظات الإصدار\n\n- فتحنا التصدير الربعي بدون Excel.\n- أصلحنا ترميز العربية في قائمة العملاء.\n- شاركنا الصفوف المصفّاة مع فريق المالية.\n\nالتالي: مقارنة التصديرين والاحتفاظ بالفرق.\n'],
    word: ['تقرير.docx', 'test-files/word-arabic.docx'],
    powerpoint: ['مراجعة.pptx', 'test-files/powerpoint-rich.pptx'],
    pdf: ['دليل.pdf', 'src/samples/arabic-english-guide.pdf'],
    epub: ['دفتر-المنارة.epub', 'src/samples/arabic-lighthouse-notebook.epub'],
    'large-csv': ['طلبات-120000.csv', largeCsvText('رقم الطلب,المدينة,المبلغ,الحالة', ['الرياض', 'جدة', 'الدمام', 'مكة'], ['مدفوع', 'قيد الانتظار', 'مسترد'])],
    excel: ['الميزانية.xlsx', [['البند', 'الكمية', 'سعر الوحدة', 'الإجمالي'], ['مكاتب', 4, 320, { t: 'n', f: 'B2*C2', v: 1280 }], ['كراسي', 8, 95, { t: 'n', f: 'B3*C3', v: 760 }], ['شاشات', 6, 210, { t: 'n', f: 'B4*C4', v: 1260 }], ['الإجمالي', '', '', { t: 'n', f: 'SUM(D2:D4)', v: 3300 }]]],
  },
}
const pagePath = { csv: '/csv-viewer', json: '/json-viewer', text: '/txt-viewer', excel: '/excel-viewer', word: '/word-viewer', powerpoint: '/powerpoint-viewer', pdf: '/pdf-viewer', 'large-csv': '/large-csv-viewer', epub: '/epub-viewer' }
const readySelector = { csv: '#data-table [id^="cell-"]', json: '#tree-view .row', text: '#text-editor', excel: '#data-table [id^="cell-"]', word: '#word-document section.docx', powerpoint: '#slide-thumbnail-4 .slide-thumbnail-picture > *', pdf: '#pdf-pages .page[data-loaded] canvas', 'large-csv': '#data-table [id^="cell-"]', epub: '#epub-book .epub-chapter img' }
// What is opened after the file shows, so the picture shows the viewer's main panel (the ePub reader's contents).
const afterOpen = { epub: `document.querySelector('#panel-toggle-button').click()` }

// Tool pages whose name alone doesn't say what comes out (their content JSON has `example` and `screenshot.image` = the slug): the
// page's first sample button is clicked (`files` instead: these files go to the file input, for tools that need two), `action`
// runs, and the picture is taken once `ready` matches.
const setValue = (selector, value) =>
  `(() => { const field = document.querySelector('${selector}'); const value = ${value}; Object.getOwnPropertyDescriptor(field.constructor.prototype, 'value').set.call(field, value); field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })()`
const optionNamed = (selector, name) => `[...document.querySelector('${selector}').options].find((option) => option.text === '${name}').value`
const sampleText = (constantName) => new RegExp(`const ${constantName} = \`([\\s\\S]*?)\``).exec(fs.readFileSync(path.join(projectRoot, 'src/samples/toolSamples.ts'), 'utf8'))[1]
const toolShots = {
  'jwt-decoder': { ready: `document.querySelector('#jwt-payload')?.value` },
  jsonpath: { action: setValue('#path-query-input', `'$.orders[*].total'`), ready: `document.querySelector('#query-count')` },
  'json-to-toon': { ready: `document.querySelector('#json-toon-output')?.value` },
  'json-schema': { action: `document.querySelector('#schema-generate-button').click()`, ready: `document.querySelector('#schema-input')?.value` },
  'json-to-typescript': { ready: `document.querySelector('#converted-text')` },
  'json-escape': { action: `document.querySelector('#escape-mode-button').click()`, ready: `document.querySelector('#tree-view .row') && !document.querySelector('#json-text-input').value.startsWith('"')` },
  'base64-encode-decode': { ready: `document.querySelector('#base64-output')?.value` },
  'url-encode-decode': { ready: `document.querySelector('#url-output')?.value` },
  'jsonl-viewer': { ready: `document.querySelector('#tree-view .row')` },
  'json-repair': { ready: `document.querySelector('#json-dialog[open]')` },
  'json-graph': { ready: `document.querySelector('#graph-view svg g')` },
  'csv-to-sql': { ready: `document.querySelector('#table-text-output')?.value` },
  'csv-to-latex': { ready: `document.querySelector('#table-text-output')?.value` },
  'csv-to-fixed-width': { ready: `document.querySelector('#table-text-output')?.value` },
  'xml-to-csv': { ready: `document.querySelector('#data-table [id^="cell-"]')` },
  'sql-on-csv': { action: `${setValue('#query-sql-input', `'SELECT region, SUM(amount) AS total FROM data GROUP BY region ORDER BY total DESC'`)}; setTimeout(() => document.querySelector('#query-run-button').click(), 300)`, ready: `document.querySelector('#query-result-count')` },
  'pivot-table': { action: `${setValue('#group-of-select', optionNamed('#group-of-select', 'amount'))}; setTimeout(() => { ${setValue('#group-agg-select', `'sum'`)}; ${setValue('#group-by-select', optionNamed('#group-by-select', 'region'))} }, 200); setTimeout(() => ${setValue('#group-across-select', optionNamed('#group-across-select', 'product'))}, 500)`, ready: `document.querySelector('#pivot-table')` },
  'mask-data': { action: `document.querySelector('#mask-next-button').click()`, ready: `document.querySelector('#mask-preview-table')` },
  'test-data-generator': { noFile: true, action: `document.querySelector('#test-data-column-phone').click()`, ready: `!document.querySelector('#test-data-column-phone').checked && document.querySelector('#test-data-preview td')` },
  'compare-csv': { files: [['prices-old.csv', sampleText('OLD_PRICES_CSV')], ['prices-new.csv', sampleText('NEW_PRICES_CSV')]], ready: `document.querySelector('#compare-csv-summary')` },
  'csv-validator': { ready: `document.querySelector('#dock-panel-issues [id^="issue-"]')` },
  'fill-down': { action: `document.querySelector('#fill-down-column-button').click()`, ready: `document.querySelector('#data-table [id^="cell-"]')` },
  'split-column': { action: `document.querySelector('dialog[open] .dlg-foot .primary').click()`, ready: `!document.querySelector('dialog[open]') && document.querySelector('#data-table [id^="cell-"]')` },
  transpose: { action: `document.querySelector('dialog[open] .dlg-foot .primary').click()`, ready: `!document.querySelector('dialog[open]') && document.querySelector('#data-table [id^="cell-"]')` },
  'merge-pdf': { files: [['report-3-pages.pdf', fs.readFileSync(path.join(projectRoot, 'src/samples/report-3-pages.pdf'))], ['letter-2-pages.pdf', fs.readFileSync(path.join(projectRoot, 'src/samples/letter-2-pages.pdf'))]], ready: `!document.querySelector('#merge-pdf-button').disabled` },
  'compress-pdf': { action: `document.querySelector('#compress-pdf-button').click()`, ready: `document.querySelector('#tool-result')?.offsetHeight` },
  // Edit PDF shows a text box really added: pdf.js's editor takes only real pointer input, so it is clicked and typed into over CDP.
  'edit-pdf': {
    action: `document.querySelector('#edit-mode-text-button').click()`,
    input: async (locale) => {
      const point = await evaluate(`(() => { const page = document.querySelector('#edit-pdf-tool canvas').getBoundingClientRect(); return { x: Math.round(page.left + page.width * 0.3), y: Math.round(page.top + page.height * 0.45) } })()`)
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', clickCount: 1 })
      await sleep(500)
      await send('Input.insertText', { text: locale === 'ar' ? 'تمت الموافقة: انظر الأرقام في الصفحة 2' : 'Approved: see the figures on page 2' })
    },
    ready: `document.querySelector('#edit-pdf-tool canvas')`,
  },
  'pdf-to-word': { action: `document.querySelector('#pdf-to-word-button').click()`, ready: `document.querySelector('#tool-result')?.offsetHeight` },
  'json-formatter': { action: `document.querySelector('#format-button').click()`, ready: `document.querySelector('#json-text-input')?.value.includes('\\n  ')` },
  'sign-pdf': {
    action: `document.querySelector('#sign-open-dialog-button').click(); setTimeout(() => document.querySelector('#sign-tab-type').click(), 300); setTimeout(() => ${setValue('dialog[open] input[type="text"]', `'Alex Morgan'`)}, 700)`,
    ready: `document.querySelector('dialog[open] input[type="text"]')?.value === 'Alex Morgan'`,
  },
  'word-mail-merge': { files: [['letter-template.docx', fs.readFileSync(path.join(projectRoot, 'src/samples/letter-template.docx'))], ['customers.csv', sampleText('CUSTOMERS_CSV')]], action: `document.querySelector('#word-mail-merge-button').click()`, ready: `document.querySelector('#tool-result')?.offsetHeight` },
}
// `node scripts/take-screenshots.mjs jsonpath csv-viewer` draws only those pictures (viewer ids or tool slugs).
const onlyNames = process.argv.slice(2)
const isWanted = (name) => onlyNames.length === 0 || onlyNames.includes(name)

function writeSampleFile(locale, viewerId) {
  const [name, content] = sampleFiles[locale][viewerId]
  fs.mkdirSync(path.join(scratchFolder, locale), { recursive: true })
  const filePath = path.join(scratchFolder, locale, name)
  if (viewerId === 'excel') {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(content), locale === 'ar' ? 'الميزانية' : 'Budget')
    fs.writeFileSync(filePath, XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }))
  } else if (viewerId === 'word' || viewerId === 'powerpoint' || viewerId === 'pdf' || viewerId === 'epub') {
    fs.copyFileSync(path.join(projectRoot, content), filePath)
  } else {
    fs.writeFileSync(filePath, '﻿' + content)
  }
  return filePath
}

// ---------------------------------------------------------------- static server and Chrome over the DevTools protocol

const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent((request.url ?? '/').split('?')[0])
  const candidate = path.join(distFolder, pathname)
  const filePath = fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : fs.existsSync(path.join(candidate, 'index.html')) ? path.join(candidate, 'index.html') : path.join(distFolder, '404.html')
  response.writeHead(200, { 'content-type': contentTypes[path.extname(filePath)] ?? 'application/octet-stream' })
  fs.createReadStream(filePath).pipe(response)
})
await new Promise((resolve) => server.listen(0, resolve))
const origin = `http://localhost:${server.address().port}`

const chromePort = 9500 + Math.floor(Math.random() * 300)
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${chromePort}`, `--user-data-dir=${path.join(scratchFolder, 'profile')}`, `--window-size=${WIDTH},${HEIGHT}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
let targets = []
for (let attempt = 0; attempt < 60 && !targets.some((target) => target.type === 'page'); attempt++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${chromePort}/json`)).json()
  } catch {
    await sleep(250)
  }
}
const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
await new Promise((resolve) => (socket.onopen = resolve))
let nextMessageId = 0
const pendingReplies = new Map()
socket.onmessage = (event) => {
  const data = JSON.parse(event.data)
  if (data.id && pendingReplies.has(data.id)) {
    pendingReplies.get(data.id)(data)
    pendingReplies.delete(data.id)
  }
}
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextMessageId
    pendingReplies.set(id, (reply) => (reply.error ? reject(new Error(`${method}: ${JSON.stringify(reply.error)}`)) : resolve(reply.result)))
    socket.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
async function waitFor(expression, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(`Boolean(${expression})`).catch(() => false)) return
    await sleep(100)
  }
  throw new Error(`Timed out waiting for ${description}`)
}
await send('Page.enable')
await send('Runtime.enable')
await send('DOM.enable')
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false })
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

async function capture(locale, name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  const pngFile = path.join(scratchFolder, `${locale}-${name}.png`)
  fs.writeFileSync(pngFile, Buffer.from(data, 'base64'))
  const webpFile = path.join(projectRoot, 'public', screenshotAddress(name, locale))
  execFileSync('cwebp', ['-quiet', '-q', '82', pngFile, '-o', webpFile])
  console.log(`${path.relative(projectRoot, webpFile)}: ${Math.round(fs.statSync(webpFile).size / 1024)} KB`)
}

fs.mkdirSync(outputFolder, { recursive: true })
for (const locale of ['en', 'ar']) {
  for (const [slug, shot] of Object.entries(toolShots).filter(([slug]) => isWanted(slug))) {
    await send('Page.navigate', { url: `${origin}/${locale}/${slug}` })
    await waitFor(`document.readyState === 'complete' && (${shot.noFile ? `document.querySelector('#test-data-tool')` : shot.files ? `document.querySelector('input[type=file]')` : `document.querySelector('[id^="sample-button-"]')`})`, `${locale}/${slug} to load`)
    await sleep(500)
    if (shot.files) {
      const files = shot.files.map(([name, content]) => {
        const filePath = path.join(scratchFolder, name)
        fs.writeFileSync(filePath, content)
        return filePath
      })
      const { root } = await send('DOM.getDocument')
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
      await send('DOM.setFileInputFiles', { nodeId, files })
    } else if (!shot.noFile) {
      await evaluate(`document.querySelector('[id^="sample-button-"]').click()`)
    }
    if (shot.action) {
      await sleep(2500)
      await evaluate(shot.action)
    }
    if (shot.input) {
      await sleep(800)
      await shot.input(locale)
    }
    await waitFor(shot.ready, `${locale}/${slug} to show its result`)
    // A tool drawn on the page (not in a full-screen viewer) is scrolled to the top of the picture.
    await evaluate(`(() => { const tool = [document.querySelector('#tool-result'), document.querySelector('#tool-workspace')].find((element) => element?.offsetHeight); if (tool) window.scrollTo(0, tool.getBoundingClientRect().top + window.scrollY - 16) })()`)
    await sleep(900)
    await capture(locale, slug)
    // Viewers keep some choices (the JSON query) for the next page; each picture starts clean.
    await evaluate('localStorage.clear()')
  }
  for (const viewerId of Object.keys(pagePath).filter(isWanted)) {
    await send('Page.navigate', { url: `${origin}/${locale}${pagePath[viewerId]}` })
    await waitFor(`document.readyState === 'complete' && document.querySelector('#file-input')`, `${locale}${pagePath[viewerId]} to load`)
    await sleep(300)
    const { root } = await send('DOM.getDocument')
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
    await send('DOM.setFileInputFiles', { nodeId, files: [writeSampleFile(locale, viewerId)] })
    await waitFor(`document.querySelector('${readySelector[viewerId]}')`, `the ${viewerId} file to show`)
    if (afterOpen[viewerId]) await evaluate(afterOpen[viewerId])
    await sleep(900)
    await capture(locale, viewerId)
  }
}
chrome.kill()
server.close()
process.exit(0)

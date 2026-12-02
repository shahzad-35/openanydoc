import { faqItems, toolCards } from '../../content'
import { formatDefinitions } from '../../formats/registry'
import { isolateLeftToRight, useT } from '../../i18n'
import type { MessageKey } from '../../i18n'
import { pageSeo } from '../../seo'
import { LARGE_FILE_WARNING_BYTES } from '../../useFileIntake'
import { ALL_TOOLS_PATH, findLiveTool, findToolIcon, liveTools, toolPath } from '../../tools/registry'
import { viewers } from '../../viewers'
import type { Viewer } from '../../viewers'
import { getReleasedFormats } from '../../whatsNew'
import { FormatCapabilities } from '../DropPanel'
import NewBadge from '../NewBadge'
import { PageLink } from '../SiteFooter'
import { KitIcon, MiniFormatIcon } from '../KitIcon'
import type { MiniFormat } from '../KitIcon'

const MEGABYTE = 1024 * 1024

// "What do you want to do?": common goals in the visitor's words, each sending them to the tool that does it.
const goalCards: { slug: string; goalKey: MessageKey }[] = [
  { slug: 'compress-pdf', goalKey: 'home.goals.compressPdf' },
  { slug: 'merge-pdf', goalKey: 'home.goals.mergePdf' },
  { slug: 'mask-data', goalKey: 'home.goals.maskData' },
  { slug: 'excel-viewer', goalKey: 'home.goals.excelViewer' },
  { slug: 'json-repair', goalKey: 'home.goals.jsonRepair' },
  { slug: 'pdf-to-word', goalKey: 'home.goals.pdfToWord' },
  { slug: 'sign-pdf', goalKey: 'home.goals.signPdf' },
  { slug: 'csv-viewer', goalKey: 'home.goals.csvViewer' },
]

export function GoalCards({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useT()
  return (
    <section id="goal-cards" aria-labelledby="goal-cards-heading" className="section-gap">
      <h2 id="goal-cards-heading" className="type-h2 text-center">{t('home.goals.heading')}</h2>
      <ul id="goal-cards-list" className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {goalCards.flatMap(({ slug, goalKey }) => {
          const tool = findLiveTool(slug)
          if (!tool) return []
          return [
            <li key={slug}>
              <PageLink id={`goal-card-link-${slug}`} path={toolPath(tool)} onNavigate={onNavigate} className="flex h-full min-h-11 items-center gap-3 rounded-[18px] border-2 border-rule bg-paper-raised p-4 font-semibold text-ink transition-colors duration-200 hover:border-accent">
                <span aria-hidden="true" className={`nav-icon nav-icon-${findToolIcon(tool)} shrink-0`} />
                {t(goalKey)}
              </PageLink>
            </li>,
          ]
        })}
      </ul>
    </section>
  )
}

// Four numbers, all read from the code: live tools, live formats, their extensions, and the bytes that leave the device.
export function StatsRow() {
  const { t } = useT()
  const releasedFormats = getReleasedFormats()
  const extensions = releasedFormats.flatMap(({ viewer }) => viewer.extensions)
  const stats = [
    { id: 'tools', value: liveTools.length, title: t('stats.tools.title'), text: t('stats.tools.text') },
    { id: 'types', value: releasedFormats.length, title: t('stats.types.title'), text: t('stats.types.text') },
    { id: 'extensions', value: extensions.length, title: t('stats.extensions.title'), text: extensions.join('  '), isCode: true },
    { id: 'bytes', value: 0, title: t('stats.bytes.title'), text: t('stats.bytes.text') },
  ]
  return (
    <section id="stats" aria-label={t('stats.label')} className="section-gap">
      <ul className="grid gap-10 sm:grid-cols-2">
        {stats.map((stat) => (
          <li key={stat.id} id={`stat-${stat.id}`}>
            <p className="stat-number">{stat.value}</p>
            <h2 className="type-h3 mt-3">{stat.title}</h2>
            <p dir={stat.isCode ? 'ltr' : undefined} className={`mt-1 text-ink-soft ${stat.isCode ? 'font-mono text-[15px] text-start' : ''}`}>
              {stat.text}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

type FormatGroup = { id: string; format: MiniFormat; titleKey: MessageKey; viewerIds: Viewer['id'][]; noteKey: MessageKey }

const formatGroups: FormatGroup[] = [
  { id: 'spreadsheets', format: 'xlsx', titleKey: 'formats.group.spreadsheets', viewerIds: ['csv', 'excel'], noteKey: 'formats.note.spreadsheets' },
  { id: 'data', format: 'json', titleKey: 'formats.group.data', viewerIds: ['json'], noteKey: 'formats.note.data' },
  { id: 'text', format: 'txt', titleKey: 'formats.group.text', viewerIds: ['text'], noteKey: 'formats.note.text' },
  { id: 'word', format: 'docx', titleKey: 'formats.group.word', viewerIds: ['word'], noteKey: 'formats.note.word' },
  { id: 'powerpoint', format: 'pptx', titleKey: 'formats.group.powerpoint', viewerIds: ['powerpoint'], noteKey: 'formats.note.powerpoint' },
  { id: 'epub', format: 'epub', titleKey: 'formats.group.epub', viewerIds: ['epub'], noteKey: 'formats.note.epub' },
  { id: 'pdf', format: 'pdf', titleKey: 'formats.group.pdf', viewerIds: ['pdf'], noteKey: 'formats.note.pdf' },
  { id: 'image', format: 'image', titleKey: 'formats.group.image', viewerIds: ['image'], noteKey: 'formats.note.image' },
]

const jsonLimitMegabytes = (formatDefinitions.find((definition) => definition.viewerId === 'json')?.maxFileBytes ?? 0) / MEGABYTE

// Every format grouped by what it is for, with its extensions as chips and one line of fine print. The name keeps at least
// 11rem and the chips wrap in the room left (seven JSON extensions squeezed the name to one word a line). The rows keep the
// extension-row / extension-capabilities ids that scripts/test-whats-new.mjs reads.
export function FormatGrid({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { locale, t } = useT()
  const noteValues = { limit: isolateLeftToRight(`${jsonLimitMegabytes} MB`), size: isolateLeftToRight(`${LARGE_FILE_WARNING_BYTES / MEGABYTE} MB`) }
  return (
    <section id="formats" aria-labelledby="formats-heading" className="section-gap">
      <h2 id="formats-heading" className="type-h2 text-balance">{t('formats.heading')}</h2>
      <p className="type-lead mt-3 max-w-[640px] text-ink-soft">{t('formats.lead')}</p>
      <div className="mt-8 grid gap-5 md:grid-cols-2">
        {formatGroups.map((group) => (
          <div key={group.id} id={`format-group-${group.id}`} className="soft-card">
            <h3 className="type-h3 flex items-center gap-3">
              <MiniFormatIcon format={group.format} size={28} />
              {t(group.titleKey)}
            </h3>
            <ul className="mt-5 space-y-5">
              {group.viewerIds.map((viewerId) => {
                const viewer = viewers.find((candidate) => candidate.id === viewerId) as Viewer
                const card = toolCards[locale].find((candidate) => candidate.path === viewer.toolPath)
                return (
                  <li key={viewerId} id={`extension-row-${viewerId}`} className="grid gap-2 sm:grid-cols-[minmax(11rem,1fr)_minmax(0,max-content)] sm:items-start">
                    <div>
                      <p className="font-semibold">
                        {viewer.toolPath && card ? (
                          <PageLink id={`tool-card-link-${viewer.toolPath.slice(1)}`} path={viewer.toolPath} onNavigate={onNavigate} className="underline-offset-4 hover:text-accent hover:underline">
                            {card.linkText}
                          </PageLink>
                        ) : (
                          viewer.label
                        )}
                        <NewBadge viewerId={viewerId} />
                      </p>
                      <p className="mt-0.5 text-sm text-ink-soft">
                        <FormatCapabilities idPrefix="extension-capabilities" viewerId={viewerId} />
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:justify-end">
                      {viewer.extensions.map((extension) => (
                        <span key={extension} dir="ltr" className="chip">
                          {extension}
                        </span>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="mt-5 text-sm text-ink-soft">{t(group.noteKey, noteValues)}</p>
          </div>
        ))}
        <VideoFormatCard onNavigate={onNavigate} />
      </div>
      {/* Cards for tool pages that work across formats (Mask data), under the format groups. */}
      {toolCards[locale]
        .filter((card) => !viewers.some((viewer) => viewer.toolPath === card.path))
        .map((card) => (
          <div key={card.path} id={`tool-card-${card.path.slice(1)}`} className="soft-card mt-5">
            <p className="font-semibold">
              <PageLink id={`tool-card-link-${card.path.slice(1)}`} path={card.path} onNavigate={onNavigate} className="underline-offset-4 hover:text-accent hover:underline">
                {card.linkText}
              </PageLink>
            </p>
            <p className="mt-0.5 text-sm text-ink-soft">{card.text}</p>
          </div>
        ))}
      <ul id="landing-links-list" aria-label={t('about.moreFileTools')} className="mt-6 flex flex-wrap gap-2">
        {/* The hubs, which list every landing page, converter and tool (too many to show here one by one). */}
        {['/data-tools', '/pdf-tools', '/image-tools', '/video-tools', ALL_TOOLS_PATH].map((hubPath) => (
          <li key={hubPath}>
            <PageLink id={`hub-link-${hubPath.slice(1)}`} path={hubPath} onNavigate={onNavigate} className="pill-link border-2 border-line text-sm">
              {pageSeo[locale][hubPath].linkText}
            </PageLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Video has no viewer in the format registry, so its card links the video player and the video tools hub instead of extension rows.
function VideoFormatCard({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { locale, t } = useT()
  const videoPlayer = findLiveTool('video-player')
  if (!videoPlayer) return null
  return (
    <div id="format-group-video" className="soft-card">
      <h3 className="type-h3 flex items-center gap-3">
        <span aria-hidden="true" className={`nav-icon nav-icon-${findToolIcon(videoPlayer)} shrink-0`} />
        {t('formats.group.video')}
      </h3>
      <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
        {['/video-player', '/video-tools'].map((path) => (
          <li key={path}>
            <PageLink id={`format-video-link-${path.slice(1)}`} path={path} onNavigate={onNavigate} className="font-semibold underline-offset-4 hover:text-accent hover:underline">
              {pageSeo[locale][path].linkText}
            </PageLink>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-sm text-ink-soft">{t('formats.note.video')}</p>
    </div>
  )
}

// Uploading versus reading locally, side by side.
export function PrivacyContrast() {
  const { t } = useT()
  return (
    <section id="privacy" aria-labelledby="privacy-heading" className="section-gap">
      <h2 id="privacy-heading" className="type-h2 text-balance">{t('privacy.heading')}</h2>
      <p id="privacy-note" className="type-lead mt-3 max-w-[640px] text-ink-soft">{t('about.privacyText')}</p>
      <div className="mt-8 grid gap-5 md:grid-cols-2">
        <div id="privacy-upload" className="soft-card">
          <span className="grid size-12 place-items-center rounded-2xl bg-paper-raised text-(--txt-base) dark:text-(--txt)">
            <KitIcon name="upload" />
          </span>
          <h3 className="type-h3 mt-4">{t('privacy.uploadTitle')}</h3>
          <p className="mt-2 text-ink-soft">{t('privacy.uploadText')}</p>
        </div>
        <div id="privacy-local" className="soft-card">
          <span className="grid size-12 place-items-center rounded-2xl bg-paper-raised text-(--ok-base) dark:text-(--ok)">
            <KitIcon name="shield" />
          </span>
          <h3 className="type-h3 mt-4">{t('privacy.localTitle')}</h3>
          <p className="mt-2 text-ink-soft">{t('privacy.localText')}</p>
        </div>
      </div>
    </section>
  )
}

// The home page's questions, as a quiet list (the build writes them as FAQPage data too, so they stay on the page).
export function FaqSection() {
  const { locale, t } = useT()
  return (
    <section id="faq-section" aria-labelledby="faq-heading" className="section-gap">
      <h2 id="faq-heading" className="type-h2 text-balance">{t('about.faqHeading')}</h2>
      <dl id="faq-list" className="mt-8 grid gap-x-10 border-t border-line md:grid-cols-2">
        {faqItems[locale].map((item, position) => (
          <div key={item.question} id={`faq-item-${position + 1}`} className="border-b border-line py-5">
            <dt className="text-lg font-semibold">{item.question}</dt>
            <dd className="mt-2 text-ink-soft">{item.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const ctaItemKeys = ['cta.item1', 'cta.item2', 'cta.item3'] as const

export function ClosingCta({ onOpenFile }: { onOpenFile: () => void }) {
  const { t } = useT()
  return (
    <section id="closing-cta" aria-labelledby="cta-heading" className="section-gap text-center">
      <h2 id="cta-heading" className="type-h2 text-balance">{t('cta.heading')}</h2>
      <ul className="mx-auto mt-6 flex w-fit max-w-[640px] flex-col gap-3 text-start">
        {ctaItemKeys.map((key) => (
          <li key={key} className="flex items-center gap-3 text-lg">
            <KitIcon name="check" size={22} className="shrink-0 text-(--ok-base) dark:text-(--ok)" />
            {t(key)}
          </li>
        ))}
      </ul>
      <button id="cta-open-file-button" type="button" onClick={onOpenFile} className="btn btn--primary btn--hero press mt-8">
        {t('nav.openFile')}
      </button>
      <p className="mt-4 text-sm text-ink-soft">{t('cta.finePrint')}</p>
    </section>
  )
}

// How the hero demo is used with a mouse, a keyboard and touch, and that it is simulated.
export function DemoNote() {
  const { t } = useT()
  return (
    <section id="demo-note" aria-labelledby="demo-note-heading" className="mx-auto max-w-[1120px] px-5 pb-10 text-sm text-ink-soft">
      <h2 id="demo-note-heading" className="font-semibold text-ink">{t('demoNote.heading')}</h2>
      <p className="mt-2 max-w-[760px]">{t('demoNote.text')}</p>
      <p className="mt-2 font-semibold">{t('demoNote.simulated')}</p>
      <p className="mt-1 max-w-[760px]">{t('demoNote.simulatedScope')}</p>
    </section>
  )
}

import { Fragment } from 'react'
import { useT } from '../i18n'
import { CONTACT_EMAIL } from '../legalContent'
import { pageSeo } from '../seo'
import type { ToolContent, ToolQuestion } from '../tools/registry'
import { screenshotAddress, type Viewer } from '../viewers'
import { PrivacySection } from './AboutSections'
import { PageLink } from './SiteFooter'

// The answer's `link` phrase becomes a link to that page; the text stays the same as the FAQPage data the build writes.
function withPageLink(item: ToolQuestion, onNavigate: (path: string) => void) {
  if (!item.link) return item.answer
  const [before, after] = item.answer.split(item.link.text)
  if (after === undefined) return item.answer
  return (
    <>
      {before}
      <PageLink id={`format-faq-link-${item.link.path.slice(1)}`} path={item.link.path} onNavigate={onNavigate} className="underline underline-offset-2 hover:text-accent">
        {item.link.text}
      </PageLink>
      {after}
    </>
  )
}

// The text of a tool page under the tool: numbered steps ("How it works"), a worked example (input and output), the screenshot, what it handles, a comparison
// table, what it can't do, the questions and answers, related pages, then the privacy note. Read from the tool's
// src/content/tools/<slug>.<locale>.json, which the build also uses for the page's static HTML and FAQ data. `fileType` colours the
// step numbers (data-file-type in index.css).
export default function FormatGuide({ content, toolName, fileType, relatedPages, onNavigate }: { content: ToolContent; toolName: string; fileType: Viewer['id']; relatedPages: string[]; onNavigate: (path: string) => void }) {
  const { locale, t } = useT()
  return (
    <div id="format-guide" data-file-type={fileType} className="mx-auto max-w-3xl space-y-12">
      {(content.useWhen || content.useInstead) && (
        <section id="use-when-section">
          <h2 id="use-when-heading" className="type-h3">{t('tools.useWhenHeading', { tool: toolName })}</h2>
          {content.useWhen && (
            <ul id="use-when-list" className="mt-4 list-disc space-y-2 ps-6">
              {content.useWhen.map((situation, position) => (
                <li key={situation} id={`use-when-item-${position + 1}`}>{situation}</li>
              ))}
            </ul>
          )}
          {content.useInstead && (
            <>
              <h3 id="use-instead-heading" className="mt-6 font-semibold">{t('tools.useInsteadHeading')}</h3>
              <ul id="use-instead-list" className="mt-2 list-disc space-y-2 ps-6">
                {/* A page not built yet (a tool that is not live) has no words, so its line is left out. */}
                {content.useInstead.filter((item) => pageSeo[locale][item.path]).map((item) => (
                  <li key={item.path} id={`use-instead-item-${item.path.slice(1)}`}>
                    {item.text}:{' '}
                    <PageLink id={`use-instead-link-${item.path.slice(1)}`} path={item.path} onNavigate={onNavigate} className="font-medium underline underline-offset-2 hover:text-accent">
                      {pageSeo[locale][item.path].linkText ?? pageSeo[locale][item.path].heading}
                    </PageLink>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <section id="how-to-section">
        <h2 id="how-to-heading" className="type-h3">{content.stepsTitle ?? t('tools.howToHeading', { tool: content.heading })}</h2>
        <ol id="how-to-steps" className="mt-4 space-y-5">
          {content.steps.map((step, position) => (
            <li key={step.title} id={`how-to-step-${position + 1}`} className="flex gap-4">
              <span aria-hidden="true" className="control-shape type-h3 grid size-8 shrink-0 place-items-center bg-(--file-color) text-sm text-on-accent">
                {position + 1}
              </span>
              <div>
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-1 text-ink-soft">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      {content.example && (
        <section id="tool-example">
          <h2 id="tool-example-heading" className="type-h3">{content.example.title}</h2>
          <p id="tool-example-scenario" className="mt-2 text-ink-soft">{content.example.scenario}</p>
          <div className="mt-4 grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            {[
              { id: 'tool-example-before', label: content.example.beforeLabel, text: content.example.before },
              { id: 'tool-example-after', label: content.example.afterLabel, text: content.example.after },
            ].map((pane, position) => (
              <Fragment key={pane.id}>
                {/* Points from the input to the output: down when the panes stack on a phone, toward the reading direction beside them. */}
                {position === 1 && (
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="mx-auto size-7 rotate-90 text-ink-soft sm:rotate-0 sm:rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 12h15M13 6l6 6-6 6" />
                  </svg>
                )}
                <figure id={pane.id} className="flex h-full min-w-0 flex-col overflow-hidden rounded-[22px] border-2 border-rule bg-paper-raised">
                  <figcaption className="border-b border-rule px-4 py-2 text-sm font-semibold">{pane.label}</figcaption>
                  <pre dir="ltr" className="max-h-72 flex-1 overflow-auto px-4 py-3 text-start font-mono text-[13px] leading-relaxed">{pane.text}</pre>
                </figure>
              </Fragment>
            ))}
          </div>
        </section>
      )}
      {content.screenshot && (
        <figure id="viewer-screenshot" className="overflow-hidden rounded-[22px] border-2 border-rule bg-paper-raised">
          <img src={screenshotAddress(content.screenshot.image ?? fileType, locale)} width="1200" height="750" loading="lazy" decoding="async" alt={content.screenshot.alt} className="block h-auto w-full" />
          <figcaption className="border-t border-rule px-4 py-3 text-sm text-ink-soft">{content.screenshot.caption}</figcaption>
        </figure>
      )}
      {/* Served from this site, and nothing is read until Play is pressed (preload none), so the page still makes no request elsewhere. */}
      {content.video && (
        <figure id="tool-video" className="overflow-hidden rounded-[22px] border-2 border-rule bg-paper-raised">
          <video id="tool-video-player" controls preload="none" playsInline poster={`/videos/${content.video.file}.webp`} width="1280" height="720" className="block h-auto w-full bg-ink">
            <source src={`/videos/${content.video.file}.mp4`} type="video/mp4" />
            <track kind="captions" src={`/videos/${content.video.file}.en.vtt`} srcLang="en" label="English" default={locale === 'en'} />
            <track kind="captions" src={`/videos/${content.video.file}.ar.vtt`} srcLang="ar" label="العربية" default={locale === 'ar'} />
          </video>
          <figcaption className="border-t border-rule px-4 py-3 text-sm">
            <span className="font-semibold">{content.video.title}</span>
            <details id="video-transcript" className="mt-2">
              <summary id="video-transcript-summary" className="btn btn--quiet btn--compact press list-none">{t('tools.videoTranscript')}</summary>
              {content.video.transcript.map((paragraph, position) => (
                <p key={paragraph} id={`video-transcript-paragraph-${position + 1}`} className="mt-2 text-ink-soft">{paragraph}</p>
              ))}
            </details>
          </figcaption>
        </figure>
      )}
      {content.handles && (
        <section id="handles-section">
          <h2 id="handles-heading" className="type-h3">{content.handlesTitle}</h2>
          <ul id="handles-list" className="mt-4 list-disc space-y-2 ps-6">
            {content.handles.map((item, position) => (
              <li key={item} id={`handles-item-${position + 1}`}>{item}</li>
            ))}
          </ul>
        </section>
      )}
      {content.whatHappens && (
        <section id="what-happens-section">
          <h2 id="what-happens-heading" className="type-h3">{t('tools.whatHappensHeading')}</h2>
          {content.whatHappens.map((paragraph, position) => (
            <p key={paragraph} id={`what-happens-paragraph-${position + 1}`} className="mt-4">{paragraph}</p>
          ))}
        </section>
      )}
      {content.comparison && (
        <section id="comparison-section">
          <h2 id="comparison-heading" className="type-h3">{content.comparison.title}</h2>
          <div className="mt-4 overflow-x-auto">
            <table id="comparison-table" className="w-full min-w-[560px] border-collapse text-[15px]">
              <thead>
                <tr>
                  <th scope="col" className="border-b-2 border-rule py-2 pe-3 text-start font-semibold"></th>
                  {content.comparison.columns.map((column) => (
                    <th key={column} scope="col" className="border-b-2 border-rule px-3 py-2 text-start font-semibold">{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {content.comparison.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className="border-b border-rule py-2 pe-3 text-start align-top font-medium">{row.label}</th>
                    {row.cells.map((cell, position) => (
                      <td key={position} className={`border-b border-rule px-3 py-2 align-top ${position === 0 ? 'text-ink' : 'text-ink-soft'}`}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {content.worksBest && content.mayNotKeep && (
        <section id="conversion-fit-section">
          <div className="grid gap-8 sm:grid-cols-2">
            <div>
              <h2 id="works-best-heading" className="type-h3">{t('tools.worksBestHeading')}</h2>
              <ul id="works-best-list" className="mt-4 list-disc space-y-2 ps-6">
                {content.worksBest.map((item, position) => (
                  <li key={item} id={`works-best-${position + 1}`}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h2 id="may-not-keep-heading" className="type-h3">{t('tools.mayNotKeepHeading')}</h2>
              <ul id="may-not-keep-list" className="mt-4 list-disc space-y-2 ps-6">
                {content.mayNotKeep.map((item, position) => (
                  <li key={item} id={`may-not-keep-${position + 1}`}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
          {/* The site has no server: a report is an email the visitor writes, with the file only if they choose to attach it. */}
          <a
            id="report-bad-conversion-link"
            href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t('tools.reportBadConversion.subject', { tool: toolName }))}&body=${encodeURIComponent(t('tools.reportBadConversion.body'))}`}
            className="mt-4 inline-flex min-h-11 items-center font-medium underline underline-offset-2 hover:text-accent"
          >
            {t('tools.reportBadConversion')}
          </a>
        </section>
      )}
      <section id="tool-limits-section">
        <h2 id="tool-limits-heading" className="type-h3">{t('tools.limitsHeading', { tool: toolName })}</h2>
        <ul id="tool-limits-list" className="mt-4 list-disc space-y-2 ps-6">
          {content.limits.map((limit, position) => (
            <li key={limit} id={`tool-limit-${position + 1}`}>{limit}</li>
          ))}
        </ul>
      </section>
      <section id="format-faq-section">
        <h2 id="format-faq-heading" className="type-h3">{content.faqTitle ?? t('tools.faqHeading')}</h2>
        <dl id="format-faq-list" className="rule-list mt-2">
          {content.faq.map((item, position) => (
            <div key={item.question} id={`format-faq-item-${position + 1}`} className="py-4">
              <dt className="font-medium">{item.question}</dt>
              <dd className="mt-1 text-ink-soft">{withPageLink(item, onNavigate)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section id="related-tools">
        <h2 id="related-tools-heading" className="type-h3">{t('related.heading')}</h2>
        <ul id="related-tools-list" className="mt-4 flex flex-wrap gap-3">
          {/* A page not built yet (a tool that is not live) has no words, so it is not linked. */}
          {relatedPages.filter((path) => pageSeo[locale][path]).map((path) => (
            <li key={path}>
              <PageLink
                id={`related-link-${path.slice(1)}`}
                path={path}
                onNavigate={onNavigate}
                className="control-shape solid-box inline-flex min-h-11 items-center border-rule bg-paper-raised px-4 font-medium transition-colors duration-200 hover:bg-paper"
              >
                {pageSeo[locale][path].linkText ?? pageSeo[locale][path].heading}
              </PageLink>
            </li>
          ))}
        </ul>
      </section>
      <PrivacySection />
    </div>
  )
}

import type { ReactNode } from 'react'
import { localizePath, useT } from '../i18n'
import { CONTACT_EMAIL } from '../legalContent'
import { BREADCRUMB_CHEVRON_PATH, CHECK_ICON_PATH, SOCIAL_ICON_PATHS, breadcrumbClasses, footerClasses, legalFooterLinks } from '../pages/changelogMarkup'
import { SOCIAL_PROFILES, guideAddresses, pageSeo } from '../seo'
import { ALL_TOOLS_PATH } from '../tools/registry'
import { findBreadcrumbParent, viewers, type Viewer } from '../viewers'
import { MiniFormatIcon, Wordmark, type MiniFormat } from './KitIcon'
import NewBadge from './NewBadge'
import { useInstallOption, useIsAvailableOffline } from '../pwa'

const pagesWithOwnAddress = viewers.filter((viewer) => viewer.toolPath)
const viewerGlyphs: Partial<Record<Viewer['id'], MiniFormat>> = { csv: 'csv', text: 'txt', json: 'json', excel: 'xlsx', word: 'docx', powerpoint: 'pptx', pdf: 'pdf', image: 'image', epub: 'epub' }

// A link that changes the page without reloading (the app has no router package); modified clicks open a new tab as usual.
// `path` is the address without its language ('/csv-viewer'); the link goes to the page in the current language.
// `isCurrent` marks the link to the page shown (aria-current="page").
export function PageLink({ id, path, onNavigate, children, className = 'underline underline-offset-2 hover:text-ink', isCurrent = false }: { id?: string; path: string; onNavigate: (path: string) => void; children: ReactNode; className?: string; isCurrent?: boolean }) {
  const { locale } = useT()
  const localizedPath = localizePath(locale, path)
  return (
    <a
      id={id}
      href={localizedPath}
      aria-current={isCurrent ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        onNavigate(localizedPath)
      }}
      className={className}
    >
      {children}
    </a>
  )
}

// Home › [parent] › this page, above the heading of every page but home; the same trail as the page's BreadcrumbList data
// (scripts/build-static-pages.mjs). `address` is the page's address without its language.
export function PageBreadcrumb({ address, onNavigate, className = '' }: { address: string; onNavigate: (path: string) => void; className?: string }) {
  const { locale, t } = useT()
  const pageName = (path: string) => (path === '/changelog' ? t('breadcrumb.changelog') : (pageSeo[locale][path].linkText ?? pageSeo[locale][path].heading))
  const parentAddress = findBreadcrumbParent(address, guideAddresses.includes(address))
  const linkedAddresses = parentAddress ? ['/', parentAddress] : ['/']
  return (
    <nav id="breadcrumb" aria-label={t('breadcrumb.label')} className={className ? `${breadcrumbClasses.nav} ${className}` : breadcrumbClasses.nav}>
      <ol className={breadcrumbClasses.list}>
        {linkedAddresses.map((path) => (
          <li key={path} className={breadcrumbClasses.item}>
            <PageLink id={`breadcrumb-link-${path === '/' ? 'home' : path.slice(1)}`} path={path} onNavigate={onNavigate} className={breadcrumbClasses.link}>
              {path === '/' ? t('breadcrumb.home') : pageName(path)}
            </PageLink>
            <svg aria-hidden="true" viewBox="0 0 24 24" className={breadcrumbClasses.separator} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={BREADCRUMB_CHEVRON_PATH} />
            </svg>
          </li>
        ))}
        <li className={breadcrumbClasses.item}>
          <span aria-current="page" className={breadcrumbClasses.current}>
            {pageName(address)}
          </span>
        </li>
      </ol>
    </nav>
  )
}

// Under the brand text: how to install the app (the browser's dialog, or Safari's steps on iPhone and iPad), and a line once the
// page and its tool are kept for offline use. Nothing until the browser has said which applies.
function InstallAppHint() {
  const { t } = useT()
  const { installOption, showInstallDialog } = useInstallOption()
  const isAvailableOffline = useIsAvailableOffline()
  if (installOption === 'none' && !isAvailableOffline) return null
  return (
    <div className={footerClasses.appStatus}>
      {installOption === 'prompt' && (
        <button id="install-app-button" type="button" onClick={() => void showInstallDialog()} className={footerClasses.installButton}>
          {t('footer.installApp')}
        </button>
      )}
      {installOption === 'apple' && (
        <details id="install-app-apple">
          <summary id="install-app-apple-summary" className={footerClasses.installButton}>
            {t('footer.installApp')}
          </summary>
          <p className={footerClasses.installSteps}>{t('footer.installAppleSteps')}</p>
        </details>
      )}
      {isAvailableOffline && (
        <p id="offline-ready" className={footerClasses.offlineReady}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d={CHECK_ICON_PATH} />
          </svg>
          {t('footer.availableOffline')}
        </p>
      )}
    </div>
  )
}

// The footer of every content page (home, format pages, About, Privacy, Terms, guides, changelog). `currentPath` is the page's address
// without its language. scripts/build-static-pages.mjs writes the same footer into the changelog pages: keep the two in step.
// The glyph sits next to the link, not inside it, so the anchor stays plain text (the link test reads anchors with a regular expression).
export default function SiteFooter({ currentPath, onNavigate }: { currentPath: string; onNavigate: (path: string) => void }) {
  const { locale, t } = useT()
  const isFormatPage = pagesWithOwnAddress.some((viewer) => viewer.toolPath === currentPath)
  return (
    <footer id="site-footer" className={footerClasses.footer}>
      <div className={footerClasses.inner}>
        <div className={footerClasses.columns}>
          <div className={footerClasses.brand}>
            <p className={footerClasses.brandMark}>
              <Wordmark withMark />
            </p>
            <p className={footerClasses.brandText}>{t('footer.text')}</p>
            <nav id="footer-social" aria-label={t('footer.follow')}>
              <ul className={footerClasses.socialList}>
                {SOCIAL_PROFILES.map((profile) => (
                  <li key={profile.id}>
                    <a id={`footer-link-${profile.id}`} href={profile.url} rel="me noopener" aria-label={t('footer.socialProfile', { name: profile.name })} className={footerClasses.socialLink}>
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                        <path d={SOCIAL_ICON_PATHS[profile.id]} />
                      </svg>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            <InstallAppHint />
          </div>
          <nav id="footer-viewers" aria-label={t('footer.viewers')} className={footerClasses.viewersColumn}>
            <h2 className={footerClasses.heading}>{t('footer.viewers')}</h2>
            <ul className={footerClasses.list}>
              {pagesWithOwnAddress
                .filter((viewer) => viewer.toolPath !== currentPath)
                .map((viewer) => {
                  const glyph = viewerGlyphs[viewer.id]
                  return (
                    <li key={viewer.id} className={footerClasses.item}>
                      {glyph && <MiniFormatIcon format={glyph} size={20} className="shrink-0" />}
                      <PageLink id={`footer-link-${viewer.id}`} path={viewer.toolPath as string} onNavigate={onNavigate} className={footerClasses.link}>
                        {t('viewer.name', { format: viewer.label })}
                      </PageLink>
                      <NewBadge viewerId={viewer.id} />
                    </li>
                  )
                })}
            </ul>
          </nav>
          <nav id="footer-more" aria-label={t('about.moreFileTools')}>
            <h2 className={footerClasses.heading}>{t('about.moreFileTools')}</h2>
            <ul className={footerClasses.list}>
              {/* The hubs: the data hub lists every landing page, converter and developer tool (too many for the footer). */}
              {[ALL_TOOLS_PATH, '/data-tools', '/pdf-tools', '/image-tools', '/video-tools', '/office-tools', '/ai-tools', '/guides']
                .filter((address) => address !== currentPath)
                .map((address) => (
                  <li key={address} className={footerClasses.item}>
                    <PageLink id={`footer-link-${address.slice(1)}`} path={address} onNavigate={onNavigate} className={footerClasses.link}>
                      {pageSeo[locale][address].linkText}
                    </PageLink>
                  </li>
                ))}
              {currentPath !== '/' && (
                <li className={footerClasses.item}>
                  <PageLink id="footer-link-all-types" path="/" onNavigate={onNavigate} className={footerClasses.link}>
                    {t('footer.allTypes')}
                  </PageLink>
                </li>
              )}
              {!isFormatPage && currentPath !== '/changelog' && (
                <li className={footerClasses.item}>
                  <PageLink id="footer-link-changelog" path="/changelog" onNavigate={onNavigate} className={footerClasses.link}>
                    {t('footer.whatsNew')}
                  </PageLink>
                </li>
              )}
            </ul>
          </nav>
          <nav id="footer-legal" aria-label={t('footer.legal')}>
            <h2 className={footerClasses.heading}>{t('footer.legal')}</h2>
            <ul className={footerClasses.list}>
              {legalFooterLinks.map((link) => (
                <li key={link.id} className={footerClasses.item}>
                  <PageLink id={link.id} path={link.path} onNavigate={onNavigate} className={footerClasses.link}>
                    {t(link.labelKey)}
                  </PageLink>
                </li>
              ))}
              <li className={footerClasses.item}>
                <a id="footer-link-contact" href={`mailto:${CONTACT_EMAIL}`} className={footerClasses.link}>
                  {t('footer.contact')}
                </a>
              </li>
            </ul>
          </nav>
        </div>
        <div className={footerClasses.bottom}>
          <p id="footer-disclaimer" className={footerClasses.disclaimer}>
            {t('legal.disclaimer')}
          </p>
        </div>
      </div>
    </footer>
  )
}

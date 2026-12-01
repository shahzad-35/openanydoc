// Runs on Cloudflare only for page addresses ("/", "/en…", "/ar…": run_worker_first in wrangler.jsonc); assets are served straight from dist/.
// "/" has no language of its own, so it redirects to /ar or /en by the browser's Accept-Language. Crawlers send none and get /en.
// Each request the Worker handles is recorded as events in Workers Analytics Engine (src/lib/analytics.ts lists the fields);
// the Privacy page describes them. The page itself sends nothing.
import { trackEvent } from './lib/analytics.ts'
import type { AnalyticsEnvironment } from './lib/analytics.ts'

type WorkerEnvironment = AnalyticsEnvironment & { ASSETS: { fetch(request: Request): Promise<Response> } }

const aiAssistantByHost: Record<string, string> = {
  'chatgpt.com': 'chatgpt',
  'perplexity.ai': 'perplexity',
  'copilot.microsoft.com': 'copilot',
  'gemini.google.com': 'gemini',
  'claude.ai': 'claude',
}

// The assistant's name when the visit's referrer is one of their sites (www. and other subdomains included), otherwise null.
function findAiReferralSource(refererHeader: string | null) {
  if (!refererHeader) return null
  let refererHost: string
  try {
    refererHost = new URL(refererHeader).hostname
  } catch {
    return null
  }
  const matchedHost = Object.keys(aiAssistantByHost).find((host) => refererHost === host || refererHost.endsWith(`.${host}`))
  return matchedHost ? aiAssistantByHost[matchedHost] : null
}

export default {
  async fetch(request: Request, environment: WorkerEnvironment): Promise<Response> {
    const startedAt = Date.now()
    const aiReferralSource = findAiReferralSource(request.headers.get('Referer'))
    if (aiReferralSource) trackEvent(environment, request, 'aireferral', { extra: aiReferralSource })

    try {
      const url = new URL(request.url)
      if (url.pathname !== '/') {
        const response = await environment.ASSETS.fetch(request)
        trackEvent(environment, request, 'page_request', { status: response.status, durationMs: Date.now() - startedAt })
        return response
      }

      const acceptedLanguages = (request.headers.get('Accept-Language') ?? '').split(',').map((language) => language.trim().toLowerCase().slice(0, 2))
      const preferredLanguage = acceptedLanguages.find((code) => code === 'ar' || code === 'en') ?? 'en'
      trackEvent(environment, request, 'language_redirect', { status: 302, extra: preferredLanguage })
      trackEvent(environment, request, 'page_request', { status: 302, durationMs: Date.now() - startedAt })
      return new Response(null, {
        status: 302,
        headers: { Location: `/${preferredLanguage}${url.search}`, Vary: 'Accept-Language', 'Cache-Control': 'no-store' },
      })
    } catch (error) {
      trackEvent(environment, request, 'worker_error', { durationMs: Date.now() - startedAt, extra: error instanceof Error ? error.name : 'unknown' })
      throw error
    }
  },
}

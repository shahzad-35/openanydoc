// Runs on Cloudflare only for page addresses ("/", "/en…", "/ar…": run_worker_first in wrangler.jsonc); assets are served straight from dist/.
// "/" has no language of its own: it is a permanent (301) redirect to /en, so search engines treat /en as the home page.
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

      trackEvent(environment, request, 'page_request', { status: 301, durationMs: Date.now() - startedAt })
      return Response.redirect(`${url.origin}/en${url.search}`, 301)
    } catch (error) {
      trackEvent(environment, request, 'worker_error', { durationMs: Date.now() - startedAt, extra: error instanceof Error ? error.name : 'unknown' })
      throw error
    }
  },
}

// Events the Worker writes to Workers Analytics Engine (binding ANALYTICS_EVENT_ENGINE, dataset analytics_event).
// Only page requests reach the Worker (run_worker_first in wrangler.jsonc); the page itself sends nothing. What each
// data point holds, for SQL queries:
//   index1   event name (same as blob1)
//   blob1    event name: page_request | language_redirect | aireferral | worker_error
//   blob2    path, without the query string
//   blob3    request method
//   blob4    country Cloudflare derives from the connection (the IP address itself is never read)
//   blob5    response status, or '' when there is none (worker_error)
//   blob6    extra: the chosen language (language_redirect), the assistant (aireferral), the error name (worker_error)
//   double1  1 per event (count with SUM(_sample_interval))
//   double2  time the Worker took, in milliseconds
// The Privacy page (src/legalContent.ts) describes this list; change both together.

type AnalyticsEngineDataset = { writeDataPoint(dataPoint: { indexes: string[]; blobs: string[]; doubles: number[] }): void }
export type AnalyticsEnvironment = { ANALYTICS_EVENT_ENGINE?: AnalyticsEngineDataset }
type EventDetails = { status?: number; durationMs?: number; extra?: string }

// Never throws and is not awaited: a missing binding (local runs) or a failed write leaves the response untouched.
export function trackEvent(environment: AnalyticsEnvironment, request: Request, eventName: string, details: EventDetails = {}) {
  try {
    if (!environment.ANALYTICS_EVENT_ENGINE) return
    const country = request.headers.get('cf-ipcountry') ?? (request as Request & { cf?: { country?: string } }).cf?.country ?? ''
    environment.ANALYTICS_EVENT_ENGINE.writeDataPoint({
      indexes: [eventName],
      blobs: [eventName, new URL(request.url).pathname, request.method, country, details.status === undefined ? '' : String(details.status), details.extra ?? ''],
      doubles: [1, details.durationMs ?? 0],
    })
  } catch {
    // Analytics must never change what the visitor gets.
  }
}

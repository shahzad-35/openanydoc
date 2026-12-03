// The home page (/) has no language of its own: it goes to /en, as the Worker's 301 does in production (src/worker.ts).
// Other old addresses are redirected by _redirects (and by the app, for the development server).
if (location.pathname === '/') location.replace('/en' + location.search + location.hash)

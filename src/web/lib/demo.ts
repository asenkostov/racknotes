// Demo mode: invented data in its own local database, and no connection to the server at all.
// Two ways in: `/?demo=1` inside the app, and the public copy built with VITE_DEMO=1 (GitHub Pages),
// which has no server behind it.

/** The public copy: demo and nothing else. */
export const PUBLIC_DEMO = import.meta.env.VITE_DEMO === '1';
export const DEMO = PUBLIC_DEMO || (typeof location !== 'undefined' && new URLSearchParams(location.search).get('demo') === '1');

/** Where the app is served from: '/' in Cloudflare, '/racknotes/' on GitHub Pages. */
export const BASE = import.meta.env.BASE_URL;
export const DEMO_URL = `${BASE}?demo=1`;

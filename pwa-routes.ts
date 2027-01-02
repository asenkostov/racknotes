// Page addresses the service worker must leave to the network instead of answering with the cached app.
export const NETWORK_ONLY_PAGES = [
  /^\/api\//,
  // Cloudflare Access finishes the sign-in on /cdn-cgi/access/authorized, where it sets the session cookie.
  // Answered from the cache, the code is accepted but the person is never signed in.
  /^\/cdn-cgi\//
];

import { servePhira } from '../src/phira.mjs';

const sites = new Set([
  'https://iodineteam.org',
  'https://iteamgame.dpdns.org',
  'https://iodineteam.cc.cd',
  'https://www.iodineteam.cc.cd',
]);

// The game uses simple anonymous GETs; neither preflight nor credentials are needed.
export async function handle(request, fetcher = fetch) {
  const origin = request.headers.get('Origin');
  const headers = new Headers({Vary: 'Origin'});
  if (origin !== null) {
    if (!sites.has(origin)) {
      headers.set('Cache-Control', 'no-store');
      return new Response(null, {status: 403, headers});
    }
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Expose-Headers', 'X-Phira-Package-Bytes');
  }
  const reply = await servePhira(request, fetcher);
  for (const [key, value] of reply.headers) headers.set(key, value);
  return new Response(reply.body, {status: reply.status, headers});
}

export default {fetch: request => handle(request)};

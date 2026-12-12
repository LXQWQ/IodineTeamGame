// Anonymous, read-only adapter for the public Phira catalogue.
const API = 'https://api.phira.cn/chart';
const FILE_HOSTS = new Set(['api.phira.cn', 'phira.5wyxi.com', 'phira-cdn.5wyxi.com']);
const META_LIMIT = 1024 * 1024;
const PAGE_SIZE = 30; // Phira's public chart catalogue uses one-based pages.
const ZIP_LIMIT = 20 * META_LIMIT;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

class Failure extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function fail(status, message) { throw new Failure(status, message); }

function respond(body, status = 200, extra = {}) {
  return Response.json(body, {status, headers: {
    'Cache-Control': status === 200 ? 'public, max-age=60' : 'no-store',
    'X-Content-Type-Options': 'nosniff', ...extra,
  }});
}

async function upstream(url, kind, signal, fetcher) {
  for (let hop = 0; hop <= 3; hop++) {
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !(kind === 'meta' ? url.hostname === 'api.phira.cn' : FILE_HOSTS.has(url.hostname))) {
      fail(502, 'Untrusted Phira source');
    }
    const r = await fetcher(url.href, {redirect:'manual', signal,
      headers:{Accept:kind === 'meta' ? 'application/json' : 'application/octet-stream, */*'}});
    if (r.status === 200) return r;
    await r.body?.cancel();
    if (REDIRECTS.has(r.status) && r.headers.get('location')) {
      url = new URL(r.headers.get('location'), url);
      continue;
    }
    if ([401, 403, 404, 410].includes(r.status)) fail(404, 'Public chart unavailable');
    if (r.status === 429) fail(429, 'Phira rate limit');
    fail(502, 'Phira upstream unavailable');
  }
  fail(502, 'Too many Phira redirects');
}

function readerFor(response, cap) {
  if (!response.body) fail(502, 'Empty Phira response');
  if (Number(response.headers.get('content-length')) > cap) {
    void response.body.cancel().catch(() => {});
    fail(413, 'Phira response exceeds size limit');
  }
  const reader = response.body.getReader();
  let total = 0;
  return {
    cancel: () => reader.cancel(),
    async next() {
      const chunk = await reader.read();
      if (!chunk.done && (total += chunk.value.byteLength) > cap) {
        await reader.cancel();
        fail(413, 'Phira response exceeds size limit');
      }
      return chunk;
    },
  };
}

async function metadata(url, signal, fetcher) {
  const reader = readerFor(await upstream(url, 'meta', signal, fetcher), META_LIMIT);
  const parts = [];
  let length = 0;
  for (;;) {
    const {done,value} = await reader.next();
    if (done) break;
    parts.push(value);
    length += value.length;
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  const text = new TextDecoder().decode(bytes);
  // A genuine U+FFFD round-trips; a replacement caused by malformed input does not.
  if (text.includes('\uFFFD')) {
    const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    const encoded = new TextEncoder().encode(text);
    if (encoded.length !== length - start || encoded.some((b,i) => b !== bytes[start+i])) {
      fail(502, 'Invalid UTF-8 in Phira metadata');
    }
  }
  return JSON.parse(text);
}

async function packageBody(response) {
  const reader = readerFor(response, ZIP_LIMIT);
  // Validate the ZIP local-header signature before sending a 200, even across chunks.
  const start = [], signature = [];
  while (signature.length < 4) {
    const {done,value} = await reader.next();
    if (done) fail(502, 'Invalid Phira ZIP');
    if (!value.byteLength) continue;
    start.push(value);
    signature.push(...value.subarray(0, 4 - signature.length));
  }
  if (signature.join(',') !== '80,75,3,4') {
    await reader.cancel();
    fail(502, 'Invalid Phira ZIP');
  }
  return new ReadableStream({
    start(controller) { for (const chunk of start) controller.enqueue(chunk); },
    async pull(controller) {
      const {done,value} = await reader.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel() { return reader.cancel(); },
  });
}

const visible = row => row?.reviewed === true && row.hidden === false;
export async function servePhira(request, fetcher = fetch) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return respond({error:'Method not allowed'}, 405, {Allow:'GET'});
  const match = /^\/api\/phira\/charts\/([1-9]\d{0,9})\/file$/.exec(url.pathname);
  if (!match && url.pathname !== '/api/phira/charts') return respond({error:'Not found'}, 404);
  const timeout = AbortSignal.timeout(match ? 90000 : 15000);
  // Workers support may vary by compatibility date; the deadline always applies.
  const signal = request.signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([request.signal, timeout]) : timeout;
  try {
    if (match) {
      if (url.search) fail(400, 'Unexpected parameters');
      const id = Number(match[1]);
      const row = await metadata(new URL(API + '/' + id), signal, fetcher);
      if (!visible(row) || row.id !== id) fail(404, 'Public chart unavailable');
      const file = await upstream(new URL(row.file), 'file', signal, fetcher);
      const body = await packageBody(file);
      // The validated stream has no Content-Length of its own. The client can
      // use the original size as a progress hint when the body was not encoded.
      const size = file.headers.get('content-length');
      const encoding = file.headers.get('content-encoding');
      const sized = (!encoding || encoding.toLowerCase() === 'identity') && /^[1-9]\d*$/.test(size) && Number(size) <= ZIP_LIMIT;
      return new Response(body, {headers:{'Content-Type':'application/zip',
        ...(sized ? {'X-Phira-Package-Bytes':size} : {}),
        'Content-Disposition':'attachment; filename="phira-' + id + '.zip"',
        'Cache-Control':'public, max-age=300', 'X-Content-Type-Options':'nosniff'}});
    }
    const p = url.searchParams, raw = p.get('page') ?? '1', q = (p.get('q') || '').trim();
    if ([...p.keys()].some(k => !['page','q'].includes(k) || p.getAll(k).length > 1) ||
        !/^[1-9]\d{0,4}$/.test(raw) || q.length > 100 || /[\u0000-\u001f\u007f]/.test(q)) {
      fail(400, 'Invalid catalogue parameters');
    }
    const lookup = new URL(API);
    lookup.searchParams.set('order', 'id');
    lookup.searchParams.set('page', raw);
    if (q) lookup.searchParams.set('search', q);
    const data = await metadata(lookup, signal, fetcher);
    if (!Number.isSafeInteger(data?.count) || data.count < 0 || !Array.isArray(data.results)) {
      fail(502, 'Invalid Phira catalogue');
    }
    const tracks = data.results.filter(visible).map(row => ({
      id:row.id, title:row.name, artist:row.composer, charter:row.charter,
      level:row.level, difficulty:row.difficulty,
    }));
    return respond({page:Number(raw), total:data.count, hasMore:Number(raw)*PAGE_SIZE < data.count, tracks});
  } catch (error) {
    if (timeout.aborted) return respond({error:'Phira timed out'}, 504);
    if (error instanceof Failure) return respond({error:error.message}, error.status);
    return respond({error:'Invalid or unavailable Phira response'}, 502);
  }
}

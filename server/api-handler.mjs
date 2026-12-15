import { readFile } from 'node:fs/promises';
import { CITIES, CITY_MAP, isValidCity, computeFleetStats } from './core.mjs';
import {
  parseBusesIndexHtml,
  parseBusModelHtml,
  parseTripHtml,
  parseBlockHtml,
  parseBlockExplorerHtml
} from './parsers.mjs';

const UPSTREAM = 'https://transit55.ca';

async function fetchUpstream(pathname, expectJson = false) {
  const url = `${UPSTREAM}${pathname}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Transit55-Apple-UI/1.0 (+https://github.com/muhammad3245/transit55-apple-ui)',
      'Accept': expectJson ? 'application/json, text/plain, */*' : 'text/html, */*'
    },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw new Error(`Upstream ${res.status} for ${pathname}`);
  }
  return expectJson ? res.json() : res.text();
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

/**
 * Shared handler for /api/* and /shared/core.mjs used by both local Node server and Vercel serverless function.
 */
export async function handleApiRequest(res, pathname, searchParams) {
  if (pathname === '/shared/core.mjs') {
    const coreCode = await readFile(new URL('./core.mjs', import.meta.url));
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=300'
    });
    res.end(coreCode);
    return true;
  }

  if (!pathname.startsWith('/api/')) return false;

  if (pathname === '/api/cities') {
    sendJson(res, 200, { cities: CITIES });
    return true;
  }

  // GET /api/map/:city/vehicles
  let m = pathname.match(/^\/api\/map\/([a-z]+)\/vehicles$/);
  if (m) {
    const city = m[1];
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    const ts = Date.now();
    const [vehicles, tsRaw] = await Promise.all([
      fetchUpstream(`/${city}/map/data.json?${ts}`, true),
      fetchUpstream(`/${city}/map/timestamp.txt?${ts}`, false).catch(() => '')
    ]);
    const unixTs = Number(String(tsRaw).trim()) || Math.floor(Date.now() / 1000);
    const ageSeconds = Math.max(0, Math.floor(Date.now() / 1000) - unixTs);
    sendJson(res, 200, {
      city: CITY_MAP[city],
      timestamp: unixTs,
      stale: ageSeconds > 300,
      stats: computeFleetStats(vehicles),
      vehicles
    });
    return true;
  }

  // GET /api/map/:city/shape?id=<shapeId>
  m = pathname.match(/^\/api\/map\/([a-z]+)\/shape$/);
  if (m) {
    const city = m[1];
    const id = searchParams.get('id') || '';
    if (!isValidCity(city) || !id) { sendJson(res, 400, { error: 'Invalid city or shape id' }); return true; }
    const payload = await fetchUpstream(`/json/${city}/map/trip_shape?id=${encodeURIComponent(id)}`, true);
    sendJson(res, 200, payload);
    return true;
  }

  // GET /api/search/:city?q=<query>
  m = pathname.match(/^\/api\/search\/([a-z]+)$/);
  if (m) {
    const city = m[1];
    const q = searchParams.get('q') || '';
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    if (!q.trim()) { sendJson(res, 200, { suggestions: [] }); return true; }
    const payload = await fetchUpstream(`/json/${city}/search_results?query=${encodeURIComponent(q)}`, true);
    sendJson(res, 200, payload);
    return true;
  }

  // GET /api/bus/:city/:id
  m = pathname.match(/^\/api\/bus\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, id] = m;
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    const payload = await fetchUpstream(`/json/${city}/j_bus?id=${encodeURIComponent(id)}?${Date.now()}`, true);
    sendJson(res, 200, payload);
    return true;
  }

  // GET /api/fleet/:city
  m = pathname.match(/^\/api\/fleet\/([a-z]+)$/);
  if (m) {
    const city = m[1];
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    const html = await fetchUpstream(`/${city}/buses`, false);
    sendJson(res, 200, { city, models: parseBusesIndexHtml(html, city) });
    return true;
  }

  // GET /api/fleet/:city/:slug
  m = pathname.match(/^\/api\/fleet\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, slug] = m;
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    const html = await fetchUpstream(`/${city}/buses/${encodeURIComponent(slug)}`, false);
    sendJson(res, 200, { city, slug, ...parseBusModelHtml(html) });
    return true;
  }

  // GET /api/block-explorer/:city?id=<route>&date=<YYYY-MM-DD>
  m = pathname.match(/^\/api\/block-explorer\/([a-z]+)$/);
  if (m) {
    const city = m[1];
    const routeId = searchParams.get('id') || '';
    const date = searchParams.get('date') || new Date().toISOString().slice(0, 10);
    if (!isValidCity(city) || !routeId) { sendJson(res, 400, { error: 'Provide city and route id' }); return true; }
    const html = await fetchUpstream(
      `/${city}/block_explorer?id=${encodeURIComponent(routeId)}&date=${encodeURIComponent(date)}`,
      false
    );
    sendJson(res, 200, { city, routeId, date, ...parseBlockExplorerHtml(html) });
    return true;
  }

  // GET /api/block/:city/:id
  m = pathname.match(/^\/api\/block\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, id] = m;
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    const html = await fetchUpstream(`/${city}/block/${encodeURIComponent(id)}`, false);
    sendJson(res, 200, { city, id, ...parseBlockHtml(html) });
    return true;
  }

  // GET /api/trip/:city/:id
  m = pathname.match(/^\/api\/trip\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, id] = m;
    if (!isValidCity(city)) { sendJson(res, 404, { error: 'Unknown city' }); return true; }
    const html = await fetchUpstream(`/${city}/trip/${encodeURIComponent(id)}`, false);
    sendJson(res, 200, { city, id, ...parseTripHtml(html) });
    return true;
  }

  sendJson(res, 404, { error: 'Not found' });
  return true;
}

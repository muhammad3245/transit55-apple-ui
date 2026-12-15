import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITIES, CITY_MAP, isValidCity, computeFleetStats } from './core.mjs';
import {
  parseBusesIndexHtml,
  parseBusModelHtml,
  parseTripHtml,
  parseBlockHtml,
  parseBlockExplorerHtml
} from './parsers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const ICONS_DIR = path.resolve(__dirname, '../icons');
const PORT = Number(process.env.PORT || 3555);
const UPSTREAM = 'https://transit55.ca';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf'
};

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

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function handleApi(req, res, url) {
  const p = url.pathname;

  if (p === '/api/cities') {
    return sendJson(res, 200, { cities: CITIES });
  }

  // GET /api/map/:city/vehicles
  let m = p.match(/^\/api\/map\/([a-z]+)\/vehicles$/);
  if (m) {
    const city = m[1];
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    const ts = Date.now();
    const [vehicles, tsRaw] = await Promise.all([
      fetchUpstream(`/${city}/map/data.json?${ts}`, true),
      fetchUpstream(`/${city}/map/timestamp.txt?${ts}`, false).catch(() => '')
    ]);
    const unixTs = Number(String(tsRaw).trim()) || Math.floor(Date.now() / 1000);
    const ageSeconds = Math.max(0, Math.floor(Date.now() / 1000) - unixTs);
    return sendJson(res, 200, {
      city: CITY_MAP[city],
      timestamp: unixTs,
      stale: ageSeconds > 300,
      stats: computeFleetStats(vehicles),
      vehicles
    });
  }

  // GET /api/map/:city/shape?id=<shapeId>
  m = p.match(/^\/api\/map\/([a-z]+)\/shape$/);
  if (m) {
    const city = m[1];
    const id = url.searchParams.get('id') || '';
    if (!isValidCity(city) || !id) return sendJson(res, 400, { error: 'Invalid city or shape id' });
    const payload = await fetchUpstream(`/json/${city}/map/trip_shape?id=${encodeURIComponent(id)}`, true);
    return sendJson(res, 200, payload);
  }

  // GET /api/search/:city?q=<query>
  m = p.match(/^\/api\/search\/([a-z]+)$/);
  if (m) {
    const city = m[1];
    const q = url.searchParams.get('q') || '';
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    if (!q.trim()) return sendJson(res, 200, { suggestions: [] });
    const payload = await fetchUpstream(`/json/${city}/search_results?query=${encodeURIComponent(q)}`, true);
    return sendJson(res, 200, payload);
  }

  // GET /api/bus/:city/:id
  m = p.match(/^\/api\/bus\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, id] = m;
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    const payload = await fetchUpstream(`/json/${city}/j_bus?id=${encodeURIComponent(id)}?${Date.now()}`, true);
    return sendJson(res, 200, payload);
  }

  // GET /api/fleet/:city
  m = p.match(/^\/api\/fleet\/([a-z]+)$/);
  if (m) {
    const city = m[1];
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    const html = await fetchUpstream(`/${city}/buses`, false);
    return sendJson(res, 200, { city, models: parseBusesIndexHtml(html, city) });
  }

  // GET /api/fleet/:city/:slug
  m = p.match(/^\/api\/fleet\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, slug] = m;
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    const html = await fetchUpstream(`/${city}/buses/${encodeURIComponent(slug)}`, false);
    return sendJson(res, 200, { city, slug, ...parseBusModelHtml(html) });
  }

  // GET /api/block-explorer/:city?id=<route>&date=<YYYY-MM-DD>
  m = p.match(/^\/api\/block-explorer\/([a-z]+)$/);
  if (m) {
    const city = m[1];
    const routeId = url.searchParams.get('id') || '';
    const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
    if (!isValidCity(city) || !routeId) return sendJson(res, 400, { error: 'Provide city and route id' });
    const html = await fetchUpstream(
      `/${city}/block_explorer?id=${encodeURIComponent(routeId)}&date=${encodeURIComponent(date)}`,
      false
    );
    return sendJson(res, 200, { city, routeId, date, ...parseBlockExplorerHtml(html) });
  }

  // GET /api/block/:city/:id
  m = p.match(/^\/api\/block\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, id] = m;
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    const html = await fetchUpstream(`/${city}/block/${encodeURIComponent(id)}`, false);
    return sendJson(res, 200, { city, id, ...parseBlockHtml(html) });
  }

  // GET /api/trip/:city/:id
  m = p.match(/^\/api\/trip\/([a-z]+)\/([^/]+)$/);
  if (m) {
    const [, city, id] = m;
    if (!isValidCity(city)) return sendJson(res, 404, { error: 'Unknown city' });
    const html = await fetchUpstream(`/${city}/trip/${encodeURIComponent(id)}`, false);
    return sendJson(res, 200, { city, id, ...parseTripHtml(html) });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

async function serveStatic(res, pathname) {
  if (pathname.startsWith('/icons/')) {
    const safeIcon = path.normalize(pathname.replace(/^\/icons\//, '')).replace(/^(\.\.[/\\])+/, '');
    const iconFile = path.join(ICONS_DIR, safeIcon);
    const data = await readFile(iconFile);
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(data);
  }

  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safePath = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  let target = path.join(PUBLIC_DIR, safePath);
  try {
    const data = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    return res.end(data);
  } catch (_) {
    // SPA fallback for client routes
    const indexHtml = await readFile(path.join(PUBLIC_DIR, 'index.html'));
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    return res.end(indexHtml);
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(req, res, url);
      }
      if (url.pathname === '/shared/core.mjs') {
        const coreCode = await readFile(path.resolve(__dirname, 'core.mjs'));
        res.writeHead(200, { 'Content-Type': MIME['.mjs'] });
        return res.end(coreCode);
      }
      return await serveStatic(res, url.pathname);
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || 'Upstream error' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Transit55 Apple UI running at http://127.0.0.1:${PORT}`);
  });
}

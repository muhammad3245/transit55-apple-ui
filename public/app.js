import {
  CITIES,
  CITY_MAP,
  classifyVehicle,
  formatAdherence,
  matchesVehicleFilter
} from '/shared/core.mjs';

const STORAGE_KEY = 'transit55_apple_site_v1';
const defaultState = {
  city: 'calgary',
  view: 'live',
  statusFilter: 'all',
  garageFilter: 'all',
  routeFilter: '',
  hideGhost: false,
  showCTrain: true,
  refreshInterval: 30,
  favorites: ['calgary:route:301', 'calgary:route:201'],
  history: []
};

let state = { ...defaultState };
try {
  const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  state = { ...defaultState, ...raw };
  const params = new URLSearchParams(location.search);
  if (params.get('city') && CITY_MAP[params.get('city')]) state.city = params.get('city');
  if (params.get('route') !== null) state.routeFilter = params.get('route');
  if (params.get('view') && ['live', 'fleet', 'blocks', 'saved'].includes(params.get('view'))) state.view = params.get('view');
  if (!CITY_MAP[state.city]) state.city = 'calgary';
} catch (_) {}

function syncUrlParams() {
  try {
    const p = new URLSearchParams();
    p.set('city', state.city);
    if (state.view && state.view !== 'live') p.set('view', state.view);
    if (state.routeFilter && state.routeFilter.trim()) p.set('route', state.routeFilter.trim());
    history.replaceState(null, '', `${location.pathname}?${p.toString()}`);
  } catch (_) {}
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  syncUrlParams();
}

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

const sidebarCity = $('#sidebar-city');
const toolbarCity = $('#toolbar-city');
const searchInput = $('#global-search');
const searchDropdown = $('#search-dropdown');
const garageSelect = $('#garage-filter');
const sheetBackdrop = $('#sheet-backdrop');
const sheetEyebrow = $('#sheet-eyebrow');
const sheetTitle = $('#sheet-title');
const sheetBody = $('#sheet-body');
const toastEl = $('#toast');

let livePayload = { vehicles: {}, stats: { total: 0, live: 0, ghost: 0, ontime: 0, early: 0, late: 0, garages: [] }, timestamp: 0, stale: false };
let ctrainPayload = { lines: [], stations: [], activeTrains: [], scheduledSummary: {} };
let alertsPayload = [];
let fleetModelsCache = {};
let map = null;
let markerLayer = null;
let ctrainLayer = null;
let routePolylineLayer = null;
let tileLayer = null;
let countdown = state.refreshInterval;
let timerId = null;
let selectedVehicleId = null;
let followedVehicleId = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function isFav(type, id) {
  return state.favorites.includes(`${state.city}:${type}:${id}`);
}

function toggleFav(type, id, label) {
  const key = `${state.city}:${type}:${id}`;
  if (state.favorites.includes(key)) {
    state.favorites = state.favorites.filter(k => k !== key);
    showToast(`Removed ${label}`);
  } else {
    state.favorites.unshift(key);
    showToast(`Saved ${label}`);
  }
  saveState();
  renderSaved();
}

function initCitySelects() {
  const html = CITIES.map(c => `<option value="${c.id}">${c.name} — ${c.agency}</option>`).join('');
  sidebarCity.innerHTML = html;
  toolbarCity.innerHTML = html;
  sidebarCity.value = state.city;
  toolbarCity.value = state.city;
}

/* ---------- Leaflet Map Setup (Light/Dark Synced OSM Street Tiles) ---------- */
function initMap() {
  if (typeof window.L === 'undefined') {
    $('#leaflet-map').innerHTML = `<div style="padding:24px;text-align:center;" class="t-secondary">Map tiles unavailable offline. Live vehicle list remains active.</div>`;
    return;
  }
  const c = CITY_MAP[state.city];
  map = window.L.map('leaflet-map', { zoomControl: false, preferCanvas: true }).setView(c.center, c.zoom);
  window.L.control.zoom({ position: 'bottomright' }).addTo(map);
  tileLayer = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors | Live Data: Transit55.ca'
  }).addTo(map);
  markerLayer = window.L.layerGroup().addTo(map);
  ctrainLayer = window.L.layerGroup().addTo(map);
  routePolylineLayer = window.L.layerGroup().addTo(map);
  map.on('click', () => clearMapSelection());
}

function getFilteredVehicles() {
  const entries = Object.entries(livePayload.vehicles || {});
  return entries
    .filter(([, v]) => matchesVehicleFilter(v, {
      status: state.statusFilter,
      garage: state.garageFilter,
      routeQuery: state.routeFilter,
      hideGhost: state.hideGhost
    }))
    .map(([id, v]) => ({ id, ...v }));
}

function renderMapMarkers(list) {
  if (!map || !markerLayer) return;
  markerLayer.clearLayers();

  // Keep map smooth even on 550+ vehicles by limiting off-screen or dense rendering cleanly
  const cap = list.slice(0, 650);
  for (const v of cap) {
    const lat = Number(v.Lat);
    const lon = Number(v.Lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const cls = classifyVehicle(v);
    const unitTxt = v.Bus && v.Bus !== 'NA' ? v.Bus : 'SCHED';
    const routeTxt = v.Num && v.Num !== 'NA' ? v.Num : 'OFF';
    const bearing = Number(v.Bearing);
    const arrowColor = cls === 'ontime' ? '#15733d' : cls === 'early' ? '#0b71dc' : cls === 'late' ? '#df2b20' : '#6d6d75';
    const arrowHtml = Number.isFinite(bearing) && cls !== 'ghost'
      ? `<div class="t55-bus-arrow" style="transform:rotate(${bearing}deg);color:${arrowColor};"><svg viewBox="0 0 12 9" aria-hidden="true"><path d="M6 0.5 L11.2 8.2 Q6 6.2 0.8 8.2 Z" fill="currentColor" stroke="#ffffff" stroke-width="1.1" stroke-linejoin="round"/></svg></div>`
      : '';
    const isSel = selectedVehicleId && String(selectedVehicleId) === String(v.id);
    const icon = window.L.divIcon({
      className: 't55-bus-icon',
      iconSize: [52, 52],
      iconAnchor: [26, 26],
      html: `<div class="t55-bus-wrap">${arrowHtml}<div class="t55-bus-circle ${cls} ${isSel ? 'selected' : ''}"><span class="t55-bus-unit">${escapeHtml(unitTxt)}</span><span class="t55-bus-route">${escapeHtml(routeTxt)}</span></div></div>`
    });
    const marker = window.L.marker([lat, lon], { icon, zIndexOffset: isSel ? 900 : 0 });
    marker.on('click', ev => {
      window.L.DomEvent.stopPropagation(ev);
      if (selectedVehicleId && String(selectedVehicleId) === String(v.id)) {
        inspectVehicle(v);
      } else {
        selectVehicleOnMap(v);
      }
    });
    marker.addTo(markerLayer);
  }
}

function clearMapSelection() {
  if (!selectedVehicleId && !followedVehicleId) return;
  selectedVehicleId = null;
  followedVehicleId = null;
  routePolylineLayer?.clearLayers();
  const dock = $('#map-selection-dock');
  if (dock) {
    dock.classList.add('hidden');
    dock.innerHTML = '';
  }
  renderMapMarkers(getFilteredVehicles());
  renderCTrainLayer();
}

function selectVehicleOnMap(v) {
  selectedVehicleId = v.id;
  renderMapMarkers(getFilteredVehicles());
  renderCTrainLayer();
  if (v.isCTrain) {
    drawCTrainLinePolyline(v.Num);
  } else if (v.Shape) {
    drawTripShape(v.Shape);
  } else {
    routePolylineLayer?.clearLayers();
  }

  const dock = $('#map-selection-dock');
  if (!dock) return;
  const adh = v.isCTrain ? { cls: 'early', icon: '○', label: 'Scheduled LRT' } : formatAdherence(v);
  const titleTxt = v.Num && v.Num !== 'NA' ? `Route ${v.Num}${v.Route ? ` · ${v.Route}` : ''}` : `Unit #${v.Bus}`;
  const subTxt = v.isCTrain
    ? `Next: ${v.nextStation || 'In Transit'} (${v.progressPct ?? 0}%)`
    : (v.Bus && v.Bus !== 'NA' ? `Unit #${v.Bus}${v.g ? ` · ${v.g}` : ''}` : 'Scheduled (No GPS)');
  const isFollowing = followedVehicleId === v.id;

  dock.innerHTML = `
    <div style="min-width:0;flex:1;">
      <div class="t-headline" style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(titleTxt)}</div>
      <div style="display:flex;align-items:center;gap:6px;margin-top:3px;flex-wrap:wrap;">
        <span class="t-footnote t-secondary">${escapeHtml(subTxt)}</span>
        <span class="pill pill--${adh.cls}" style="padding:2px 7px;font-size:11px;">${adh.icon} ${escapeHtml(adh.label)}</span>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
      <button id="dock-follow-btn" class="btn ${isFollowing ? 'btn--prominent' : 'btn--tinted'} btn--compact" type="button" style="min-height:34px;padding:0 10px;font-size:12px;">${isFollowing ? 'Following' : 'Follow'}</button>
      <button id="dock-details-btn" class="btn btn--prominent btn--compact" type="button" style="min-height:34px;padding:0 12px;font-size:13px;">Menu</button>
      <button id="dock-close-btn" class="btn btn--icon" type="button" aria-label="Dismiss route preview" style="width:34px;height:34px;min-width:34px;min-height:34px;">×</button>
    </div>
  `;
  dock.classList.remove('hidden');
  $('#dock-follow-btn').addEventListener('click', () => {
    followedVehicleId = followedVehicleId === v.id ? null : v.id;
    if (followedVehicleId && map && Number.isFinite(Number(v.Lat)) && Number.isFinite(Number(v.Lon))) {
      map.panTo([Number(v.Lat), Number(v.Lon)]);
      showToast(`Following ${titleTxt}`);
    }
    selectVehicleOnMap(v);
  });
  $('#dock-details-btn').addEventListener('click', () => inspectVehicle(v));
  $('#dock-close-btn').addEventListener('click', clearMapSelection);
}

function renderLive() {
  const c = CITY_MAP[state.city];
  const st = livePayload.stats || {};
  $('#live-subtitle').textContent = `${c.name} · ${c.agency}${state.routeFilter ? ` · Filtered: "${state.routeFilter}"` : ''}`;

  const pingAge = livePayload.timestamp
    ? new Date(livePayload.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';
  $('#feed-status-text').textContent = livePayload.stale ? `Stale (${pingAge})` : `Live · ${pingAge}`;
  $('#feed-dot').style.background = livePayload.stale ? 'var(--orange)' : 'var(--green)';

  $('#live-metrics').innerHTML = `
    <div class="metric-card"><div class="t-caption-1 t-secondary">Live GPS</div><div class="metric-value t-num">${st.live ?? 0}</div></div>
    <div class="metric-card"><div class="t-caption-1 t-secondary">Ghost / Sched</div><div class="metric-value t-num">${st.ghost ?? 0}</div></div>
    <div class="metric-card"><div class="t-caption-1 t-secondary">On Time</div><div class="metric-value t-num">${st.ontime ?? 0}</div></div>
    <div class="metric-card"><div class="t-caption-1 t-secondary">Next Refresh</div><div class="metric-value t-num">${state.refreshInterval === 0 ? 'Paused' : `${countdown}s`}</div></div>
  `;

  if (Array.isArray(st.garages)) {
    const prev = state.garageFilter;
    garageSelect.innerHTML = `<option value="all">All Garages</option>` +
      st.garages.map(g => `<option value="${escapeHtml(g)}">Garage ${escapeHtml(g)}</option>`).join('');
    garageSelect.value = st.garages.includes(prev) ? prev : 'all';
  }

  const isFiltered = state.statusFilter !== 'all' || state.garageFilter !== 'all' || Boolean(state.routeFilter);
  $('#clear-filters-btn').classList.toggle('hidden', !isFiltered);

  const filtered = getFilteredVehicles();
  $('#visible-count').textContent = `${filtered.length} shown`;

  renderMapMarkers(filtered);
  renderCTrainLayer();
  renderAlertsButton();
  const ctBtn = $('#ctrain-toggle-btn');
  if (ctBtn) {
    ctBtn.classList.toggle('hidden', state.city !== 'calgary');
    ctBtn.setAttribute('aria-pressed', String(state.showCTrain));
  }

  const listSlice = filtered.slice(0, 80);
  $('#vehicles-list').innerHTML = listSlice.length
    ? listSlice.map(v => {
        const adh = formatAdherence(v);
        const unitLabel = v.Bus && v.Bus !== 'NA' ? `Unit #${v.Bus}` : 'Scheduled (No GPS)';
        return `
          <button class="list-row" type="button" data-unit-id="${escapeHtml(v.id)}">
            <div style="display:flex;align-items:center;gap:12px;min-width:0;">
              <span class="route-badge">${escapeHtml(v.Num || '—')}</span>
              <div style="min-width:0;">
                <div class="t-headline" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(v.Route || 'In Service')}</div>
                <div class="t-footnote t-secondary">${escapeHtml(unitLabel)}${v.Model ? ` · ${escapeHtml(v.Model)}` : ''}${v.g ? ` · ${escapeHtml(v.g)}` : ''}</div>
              </div>
            </div>
            <span class="pill pill--${adh.cls}"><span aria-hidden="true">${adh.icon}</span> ${escapeHtml(adh.label)}</span>
          </button>`;
      }).join('')
    : `<div class="list-row t-secondary">No vehicles match the active filters.</div>`;
}

/* ---------- CTrain Red (201) & Blue (202) Layer + Service Alerts ---------- */
function drawCTrainLinePolyline(routeNum) {
  if (!map || !routePolylineLayer) return;
  routePolylineLayer.clearLayers();
  const lineDef = (ctrainPayload.lines || []).find(l => l.id === String(routeNum));
  if (!lineDef) return;
  const line = window.L.polyline(lineDef.path, { color: lineDef.color, weight: 5, opacity: 0.9 }).addTo(routePolylineLayer);
  map.fitBounds(line.getBounds(), { padding: [44, 44] });
}

function inspectCTrainStation(station) {
  const lineNames = (station.lines || []).map(l => (l === '201' ? '201 Red Line' : '202 Blue Line')).join(' · ');
  const nearbyTrains = (ctrainPayload.activeTrains || [])
    .filter(t => (station.lines || []).includes(t.Num))
    .slice(0, 8);
  openSheet(
    `Calgary · CTrain Station`,
    `${station.name} Station`,
    `
      <p class="t-subhead t-secondary" style="margin-top:0;">Served by ${escapeHtml(lineNames)}</p>
      <div class="list-section-header" style="padding-left:0;">Active Scheduled Trains (${nearbyTrains.length})</div>
      <div class="list">
        ${nearbyTrains.length
          ? nearbyTrains.map(t => `
              <button class="list-row" type="button" data-open-trip="${escapeHtml(t.Trip)}">
                <div>
                  <div class="t-headline">Route ${escapeHtml(t.Num)} · ${escapeHtml(t.Route)}</div>
                  <div class="t-footnote t-secondary">Approaching ${escapeHtml(t.nextStation)} (${t.progressPct}% complete)</div>
                </div>
                <span class="pill pill--early">○ Sched</span>
              </button>`).join('')
          : `<div class="list-row t-secondary">No active trains on this corridor right now.</div>`}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${(station.lines || []).map(l => `<button class="btn btn--tinted btn--compact" type="button" data-open-ctrain-blocks="${l}">Explore ${l} Blocks</button>`).join('')}
      </div>
    `
  );
}

function renderCTrainLayer() {
  if (!map || !ctrainLayer) return;
  ctrainLayer.clearLayers();
  if (state.city !== 'calgary' || !state.showCTrain) return;

  for (const line of ctrainPayload.lines || []) {
    if (state.routeFilter.trim()) {
      const q = state.routeFilter.trim().toLowerCase();
      if (!q.includes(line.id) && !line.name.toLowerCase().includes(q)) continue;
    }
    window.L.polyline(line.path, { color: line.color, weight: 3.5, opacity: 0.55, dashArray: '6 4' }).addTo(ctrainLayer);
  }

  for (const st of ctrainPayload.stations || []) {
    if (state.routeFilter.trim()) {
      const q = state.routeFilter.trim().toLowerCase();
      const matchStation = st.name.toLowerCase().includes(q) || (st.lines || []).some(l => q.includes(l));
      if (!matchStation) continue;
    }
    const cls = st.lines.length > 1 ? 'both' : (st.lines[0] === '201' ? 'red' : 'blue');
    const icon = window.L.divIcon({
      className: 't55-bus-icon',
      iconSize: [14, 14],
      iconAnchor: [7, 7],
      html: `<div class="t55-station-dot ${cls}" title="${escapeHtml(st.name)} Station"></div>`
    });
    const m = window.L.marker([st.lat, st.lon], { icon, zIndexOffset: 200 });
    m.on('click', ev => { window.L.DomEvent.stopPropagation(ev); inspectCTrainStation(st); });
    m.addTo(ctrainLayer);
  }

  for (const t of ctrainPayload.activeTrains || []) {
    if (state.routeFilter.trim()) {
      const tokens = state.routeFilter.split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
      if (!tokens.some(tok => t.Num === tok || t.Route.toLowerCase().includes(tok))) continue;
    }
    const isSel = selectedVehicleId === t.id;
    const arrowColor = t.Num === '201' ? '#d82932' : '#0b71dc';
    const arrowHtml = `<div class="t55-bus-arrow" style="transform:rotate(${t.Bearing}deg);color:${arrowColor};"><svg viewBox="0 0 12 9" aria-hidden="true"><path d="M6 0.5 L11.2 8.2 Q6 6.2 0.8 8.2 Z" fill="currentColor" stroke="#ffffff" stroke-width="1.1" stroke-linejoin="round"/></svg></div>`;
    const icon = window.L.divIcon({
      className: 't55-bus-icon',
      iconSize: [52, 52],
      iconAnchor: [26, 26],
      html: `<div class="t55-bus-wrap">${arrowHtml}<div class="t55-bus-circle ctrain-${t.Num} ${isSel ? 'selected' : ''}"><span class="t55-bus-unit">LRT</span><span class="t55-bus-route">${t.Num}</span></div></div>`
    });
    const m = window.L.marker([t.Lat, t.Lon], { icon, zIndexOffset: isSel ? 900 : 450 });
    m.on('click', ev => {
      window.L.DomEvent.stopPropagation(ev);
      if (selectedVehicleId === t.id) inspectVehicle(t);
      else selectVehicleOnMap(t);
    });
    m.addTo(ctrainLayer);
  }
}

async function fetchCTrain() {
  if (state.city !== 'calgary') {
    ctrainPayload = { lines: [], stations: [], activeTrains: [] };
    return renderCTrainLayer();
  }
  try {
    const res = await fetch('/api/ctrain/calgary');
    if (res.ok) {
      ctrainPayload = await res.json();
      renderCTrainLayer();
    }
  } catch (_) {}
}

function renderAlertsButton() {
  const btn = $('#alerts-btn');
  if (!btn) return;
  if (!alertsPayload.length) {
    btn.classList.add('hidden');
    return;
  }
  const qTokens = state.routeFilter.split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
  const matching = qTokens.length
    ? alertsPayload.filter(a => (a.routes || []).some(r => qTokens.includes(String(r).toLowerCase())))
    : alertsPayload;
  btn.textContent = qTokens.length && matching.length
    ? `⚠ ${matching.length} Route Alert${matching.length === 1 ? '' : 's'}`
    : `⚠ ${alertsPayload.length} Alerts`;
  btn.classList.remove('hidden');
}

function openAlertsSheet() {
  const qTokens = state.routeFilter.split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
  const list = [...alertsPayload].sort((a, b) => {
    const aMatch = (a.routes || []).some(r => qTokens.includes(String(r).toLowerCase())) ? 0 : 1;
    const bMatch = (b.routes || []).some(r => qTokens.includes(String(r).toLowerCase())) ? 0 : 1;
    return aMatch - bMatch;
  });
  openSheet(
    `${CITY_MAP[state.city].name} · Service Alerts`,
    `Active Alerts (${list.length})`,
    list.length
      ? `<div class="list" style="margin-bottom:0;">${list.map(a => `
          <div class="list-row" style="flex-direction:column;align-items:flex-start;gap:6px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${(a.routes || []).slice(0, 6).map(r => `<span class="route-badge" style="min-width:34px;height:22px;font-size:11px;">${escapeHtml(r)}</span>`).join('')}
              <span class="pill pill--late">${escapeHtml(a.effect)}</span>
            </div>
            <div class="t-headline" style="font-size:15px;">${escapeHtml(a.header)}</div>
            ${a.description && a.description !== a.header ? `<div class="t-footnote t-secondary">${escapeHtml(a.description)}</div>` : ''}
          </div>`).join('')}</div>`
      : `<div class="t-secondary">No active service alerts.</div>`
  );
}

async function fetchAlerts() {
  try {
    const res = await fetch(`/api/alerts/${state.city}`);
    if (res.ok) {
      const json = await res.json();
      alertsPayload = json.alerts || [];
      renderAlertsButton();
    }
  } catch (_) {}
}

/* ---------- Live Upstream Data Fetchers ---------- */
async function fetchLiveVehicles() {
  try {
    const res = await fetch(`/api/map/${state.city}/vehicles`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    livePayload = await res.json();
    if (followedVehicleId && livePayload.vehicles?.[followedVehicleId] && map) {
      const fv = livePayload.vehicles[followedVehicleId];
      if (Number.isFinite(Number(fv.Lat)) && Number.isFinite(Number(fv.Lon))) {
        map.panTo([Number(fv.Lat), Number(fv.Lon)]);
      }
    }
    renderLive();
    renderSaved();
  } catch (err) {
    $('#feed-status-text').textContent = 'Feed unavailable';
    $('#feed-dot').style.background = 'var(--red)';
    showToast(`Could not load live feed: ${err.message}`);
  }
}

async function drawTripShape(shapeId) {
  if (!map || !routePolylineLayer || !shapeId) return;
  routePolylineLayer.clearLayers();
  try {
    const res = await fetch(`/api/map/${state.city}/shape?id=${encodeURIComponent(shapeId)}`);
    if (!res.ok) return;
    const json = await res.json();
    const pts = (json.data || []).map(p => [Number(p.lat), Number(p.lon)]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    if (pts.length) {
      const line = window.L.polyline(pts, { color: '#0071ec', weight: 5, opacity: 0.85 }).addTo(routePolylineLayer);
      map.fitBounds(line.getBounds(), { padding: [40, 40] });
    }
  } catch (_) {}
}

/* ---------- Sheets & Inspectors ---------- */
function openSheet(eyebrow, title, html) {
  sheetEyebrow.textContent = eyebrow;
  sheetTitle.textContent = title;
  sheetBody.innerHTML = html;
  sheetBackdrop.classList.add('open');
  $('#sheet-close').focus();
}
function closeSheet() { sheetBackdrop.classList.remove('open'); }

function inspectVehicle(v) {
  const c = CITY_MAP[state.city];
  const adh = v.isCTrain ? { cls: 'early', icon: '○', label: 'Scheduled LRT' } : formatAdherence(v);
  if (v.isCTrain) drawCTrainLinePolyline(v.Num);
  else if (v.Shape) drawTripShape(v.Shape);
  if (map && Number.isFinite(Number(v.Lat)) && Number.isFinite(Number(v.Lon))) {
    map.panTo([Number(v.Lat), Number(v.Lon)]);
  }
  const fav = isFav('route', v.Num);
  const isFollowing = followedVehicleId === v.id;
  openSheet(
    `${c.name} · ${c.agency}`,
    v.Num && v.Num !== 'NA' ? `Route ${v.Num} — ${v.Route || ''}` : `Unit #${v.Bus}`,
    `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
        <div>
          <div class="t-headline">${v.isCTrain ? 'CTrain LRV (Schedule-Interpolated)' : (v.Bus !== 'NA' ? `Unit <span class="t-mono">#${escapeHtml(v.Bus)}</span>` : 'Ghost / Scheduled Trip')}</div>
          <div class="t-footnote t-secondary">${escapeHtml(v.Model || 'Model unknown')}${v.g ? ` · Garage ${escapeHtml(v.g)}` : ''}</div>
        </div>
        <span class="pill pill--${adh.cls}">${adh.icon} ${escapeHtml(adh.label)}</span>
      </div>
      <div class="list" style="margin-bottom:14px;">
        <div class="list-row"><span class="t-secondary">Block</span><span class="t-mono">${escapeHtml(v.Block || '—')}</span></div>
        <div class="list-row"><span class="t-secondary">Trip ID</span><span class="t-mono">${escapeHtml(v.Trip || '—')}</span></div>
        <div class="list-row"><span class="t-secondary">${v.isCTrain ? 'Next Station' : 'Bearing'}</span><span class="t-mono">${v.isCTrain ? escapeHtml(v.nextStation || '—') : `${v.Bearing ?? '—'}°`}</span></div>
      </div>
      ${v.Block ? `<div id="placecard-block-preview" class="card" style="padding:12px 14px;margin-bottom:14px;"><span class="t-footnote t-secondary">Loading next trips on Block #${escapeHtml(v.Block)}…</span></div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${v.Trip ? `<button class="btn btn--prominent btn--compact" type="button" data-open-trip="${escapeHtml(v.Trip)}">View Stop Timetable</button>` : ''}
        ${v.Block ? `<button class="btn btn--tinted btn--compact" type="button" data-open-block="${escapeHtml(v.Block)}">View Block</button>` : ''}
        <button class="btn ${isFollowing ? 'btn--prominent' : 'btn--tinted'} btn--compact" type="button" data-follow-unit="${escapeHtml(v.id)}">${isFollowing ? 'Following' : 'Follow Bus'}</button>
        ${v.Num && v.Num !== 'NA' ? `<button class="btn btn--tinted btn--compact" type="button" data-fav-route="${escapeHtml(v.Num)}">${fav ? 'Unstar Route' : 'Star Route'}</button>` : ''}
        <button class="btn btn--tinted btn--compact" type="button" data-copy-link="${escapeHtml(`${location.origin}/?city=${state.city}&route=${encodeURIComponent(v.Num || v.Bus || '')}`)}">Share Link</button>
      </div>
    `
  );

  if (v.Block) {
    fetch(`/api/block/${state.city}/${encodeURIComponent(v.Block)}`)
      .then(r => r.json())
      .then(data => {
        const box = $('#placecard-block-preview');
        if (!box) return;
        const trips = data.trips || [];
        const activeIdx = trips.findIndex(t => t.active || (v.Trip && t.id === String(v.Trip)));
        const nextTrips = activeIdx >= 0 ? trips.slice(activeIdx, activeIdx + 3) : trips.slice(0, 3);
        box.innerHTML = nextTrips.length
          ? `<div class="t-caption-1 t-secondary" style="text-transform:uppercase;margin-bottom:6px;">Block #${escapeHtml(v.Block)} Sequence</div>` +
            nextTrips.map((t, i) => `<div class="t-footnote" style="padding:2px 0;font-weight:${i === 0 ? '700' : '400'};">${i === 0 ? '● Now: ' : '→ Next: '}${escapeHtml(t.label)}</div>`).join('')
          : `<span class="t-footnote t-secondary">No interlining trips listed for Block #${escapeHtml(v.Block)}.</span>`;
      })
      .catch(() => { const box = $('#placecard-block-preview'); if (box) box.remove(); });
  }
}

async function openTripSheet(tripId) {
  openSheet(`${CITY_MAP[state.city].name} · Trip #${tripId}`, 'Stop Timetable', '<div class="t-secondary">Loading trip stops…</div>');
  try {
    const res = await fetch(`/api/trip/${state.city}/${encodeURIComponent(tripId)}`);
    const data = await res.json();
    const stops = data.stops || [];
    sheetTitle.textContent = data.title || `Trip #${tripId}`;
    sheetBody.innerHTML = stops.length
      ? `<div class="list">${stops.map(s => `<div class="list-row"><div><div class="t-headline">${escapeHtml(s.name)}</div><div class="t-caption-1 t-secondary">Stop #${escapeHtml(s.id)}</div></div><span class="t-mono t-accent" style="font-weight:600;">${escapeHtml(s.time)}</span></div>`).join('')}</div>`
      : `<div class="t-secondary">No stop timetable returned for this trip.</div>`;
  } catch (err) {
    sheetBody.innerHTML = `<div class="t-secondary">Failed to load trip: ${escapeHtml(err.message)}</div>`;
  }
}

async function openBlockSheet(blockId) {
  openSheet(`${CITY_MAP[state.city].name} · Block #${blockId}`, 'Block Interlining', '<div class="t-secondary">Loading block trips…</div>');
  try {
    const res = await fetch(`/api/block/${state.city}/${encodeURIComponent(blockId)}`);
    const data = await res.json();
    const trips = data.trips || [];
    sheetTitle.textContent = data.title || `Block ${blockId}`;
    sheetBody.innerHTML = trips.length
      ? `<div class="list">${trips.map(t => `<button class="list-row" type="button" data-open-trip="${escapeHtml(t.id)}"><span>${escapeHtml(t.label)}</span><span class="t-accent t-footnote" style="font-weight:600;">Stops ›</span></button>`).join('')}</div>`
      : `<div class="t-secondary">No trips found for block ${escapeHtml(blockId)}.</div>`;
  } catch (err) {
    sheetBody.innerHTML = `<div class="t-secondary">Failed to load block: ${escapeHtml(err.message)}</div>`;
  }
}

/* ---------- Fleet View ---------- */
async function loadFleet(force = false) {
  const c = CITY_MAP[state.city];
  $('#fleet-subtitle').textContent = `${c.name} · ${c.agency}`;
  if (!force && fleetModelsCache[state.city]) {
    return renderFleet(fleetModelsCache[state.city]);
  }
  $('#fleet-models-list').innerHTML = `<div class="list-row t-secondary">Loading fleet series from Transit55…</div>`;
  try {
    const res = await fetch(`/api/fleet/${state.city}`);
    const data = await res.json();
    fleetModelsCache[state.city] = data.models || [];
    renderFleet(fleetModelsCache[state.city]);
  } catch (err) {
    $('#fleet-models-list').innerHTML = `<div class="list-row t-secondary">Could not load fleet: ${escapeHtml(err.message)}</div>`;
  }
}

function renderFleet(models) {
  const q = state.routeFilter.trim().toLowerCase();
  const filtered = q ? models.filter(m => `${m.name} ${m.fleetRange}`.toLowerCase().includes(q)) : models;
  $('#fleet-count').textContent = `${filtered.length} series`;
  $('#fleet-models-list').innerHTML = filtered.length
    ? filtered.map(m => `
        <button class="list-row" type="button" data-fleet-slug="${escapeHtml(m.slug)}" data-fleet-name="${escapeHtml(m.name)}">
          <div>
            <div class="t-headline">${escapeHtml(m.name)}</div>
            <div class="t-footnote t-secondary">${escapeHtml(m.fleetRange || 'Fleet series')}${m.activeText ? ` · ${escapeHtml(m.activeText)}` : ''}</div>
          </div>
          <span class="t-secondary" aria-hidden="true">›</span>
        </button>`).join('')
    : `<div class="list-row t-secondary">No fleet models match.</div>`;
}

async function openFleetSeries(slug, name) {
  openSheet(`${CITY_MAP[state.city].name} · Fleet`, name, '<div class="t-secondary">Loading units…</div>');
  try {
    const res = await fetch(`/api/fleet/${state.city}/${encodeURIComponent(slug)}`);
    const data = await res.json();
    const units = data.units || [];
    sheetBody.innerHTML = units.length
      ? `<div class="list">${units.map(u => `<button class="list-row" type="button" data-filter-bus="${escapeHtml(u.id)}"><div><div class="t-headline">Unit <span class="t-mono">#${escapeHtml(u.id)}</span></div><div class="t-footnote t-secondary">${escapeHtml(u.summary)}</div></div>${u.badge ? `<span class="pill pill--early">${escapeHtml(u.badge)}</span>` : ''}</button>`).join('')}</div>`
      : `<div class="t-secondary">No individual units listed.</div>`;
  } catch (err) {
    sheetBody.innerHTML = `<div class="t-secondary">Failed to load series: ${escapeHtml(err.message)}</div>`;
  }
}

/* ---------- Block Explorer ---------- */
async function loadBlockExplorer() {
  const routeId = $('#block-route-input').value.trim();
  const date = $('#block-date-input').value || new Date().toISOString().slice(0, 10);
  if (!routeId) return showToast('Enter a route number first');
  $('#blocks-list').innerHTML = `<div class="list-row t-secondary">Loading blocks for Route ${escapeHtml(routeId)}…</div>`;
  try {
    const res = await fetch(`/api/block-explorer/${state.city}?id=${encodeURIComponent(routeId)}&date=${encodeURIComponent(date)}`);
    const data = await res.json();
    const groups = data.groups || [];
    const items = data.items || [];
    $('#blocks-count').textContent = `${groups.length} blocks`;
    if (!groups.length) {
      $('#blocks-list').innerHTML = `<div class="list-row t-secondary">No blocks returned for Route ${escapeHtml(routeId)} on ${escapeHtml(date)}.</div>`;
      return;
    }
    const byGroup = {};
    for (const it of items) {
      (byGroup[it.group] ||= []).push(it);
    }
    $('#blocks-list').innerHTML = groups.map(g => {
      const gItems = byGroup[g.id] || [];
      return `
        <div class="block-timeline-row">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <button class="btn btn--plain" type="button" data-open-block="${escapeHtml(g.blockId)}">Block #${escapeHtml(g.blockId)}</button>
            <span class="t-caption-1 t-secondary t-num">${gItems.length} trips</span>
          </div>
          <div class="trip-chips">
            ${gItems.map(it => {
              const isSel = /#e0ffe0|green/i.test(String(it.style || '')) || /green/i.test(String(it.className || ''));
              return `<button class="trip-chip ${isSel ? 'selected-route' : ''}" type="button" ${it.tripId ? `data-open-trip="${escapeHtml(it.tripId)}"` : ''}>${escapeHtml(it.label || it.title || 'Trip')}</button>`;
            }).join('')}
          </div>
        </div>`;
    }).join('');
  } catch (err) {
    $('#blocks-list').innerHTML = `<div class="list-row t-secondary">Failed to load blocks: ${escapeHtml(err.message)}</div>`;
  }
}

/* ---------- Saved & Preferences ---------- */
function renderSaved() {
  const c = CITY_MAP[state.city];
  const cityFavs = state.favorites.filter(k => k.startsWith(`${state.city}:`));

  const commuteCard = $('#saved-commute-card');
  if (commuteCard) {
    const pinnedRouteIds = cityFavs.filter(k => k.includes(':route:')).map(k => k.split(':')[2]);
    const allVeh = Object.values(livePayload.vehicles || {});
    const ctrainActive = ctrainPayload.activeTrains || [];
    const linesHtml = pinnedRouteIds.map(rId => {
      const buses = allVeh.filter(v => String(v.Num).toLowerCase() === rId.toLowerCase());
      const trains = ctrainActive.filter(t => String(t.Num) === rId);
      const total = buses.length + trains.length;
      const onTime = buses.filter(v => classifyVehicle(v) === 'ontime').length;
      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:0.5px solid var(--separator);">
        <span><strong>Route ${escapeHtml(rId)}</strong></span>
        <span class="t-footnote t-secondary t-num">${total} active${buses.length ? ` (${onTime} on time)` : (trains.length ? ' (scheduled LRT)' : '')}</span>
      </div>`;
    }).join('');
    commuteCard.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div>
          <div class="t-caption-1 t-secondary" style="text-transform:uppercase;">My Commute · ${escapeHtml(c.name)}</div>
          <div class="t-title-3">Live Route Pulse</div>
        </div>
        <button class="btn btn--tinted btn--compact" type="button" data-copy-link="${escapeHtml(`${location.origin}/?city=${state.city}&route=${encodeURIComponent(pinnedRouteIds.join(','))}`)}">Share Commute</button>
      </div>
      ${linesHtml || `<div class="t-subhead t-secondary">Star routes on the map to monitor them live here.</div>`}
    `;
  }

  $('#saved-count').textContent = `${cityFavs.length} saved`;
  $('#saved-list').innerHTML = cityFavs.length
    ? cityFavs.map(key => {
        const [, type, id] = key.split(':');
        return `
          <div class="list-row">
            <button class="list-row" type="button" data-jump-route="${escapeHtml(id)}" style="padding:0;flex:1;">
              <div style="display:flex;align-items:center;gap:12px;">
                <span class="route-badge">${escapeHtml(id)}</span>
                <div>
                  <div class="t-headline">${type === 'route' ? `Route ${escapeHtml(id)}` : escapeHtml(id)}</div>
                  <div class="t-footnote t-secondary">${c.name} · ${c.agency}</div>
                </div>
              </div>
              <span class="t-accent t-footnote" style="font-weight:600;">Filter Map ›</span>
            </button>
            <button class="star-btn" type="button" data-fav-route="${escapeHtml(id)}" aria-pressed="true" aria-label="Remove Route ${escapeHtml(id)}">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            </button>
          </div>`;
      }).join('')
    : `<div class="list-row t-secondary">Tap a vehicle or route on the map to star it for quick access.</div>`;

  $('#history-list').innerHTML = state.history.length
    ? state.history.map(h => `<button class="list-row" type="button" data-apply-filter="${escapeHtml(h)}"><span>${escapeHtml(h)}</span><span class="t-accent t-footnote">Filter ›</span></button>`).join('')
    : `<div class="list-row t-secondary">No recent searches.</div>`;

  $('#sidebar-pinned').innerHTML = cityFavs.slice(0, 6).map(k => {
    const id = k.split(':')[2];
    return `<button class="sidebar-item" type="button" data-jump-route="${escapeHtml(id)}"><span class="sidebar-item-left"><span class="route-badge" style="min-width:34px;height:22px;font-size:11px;">${escapeHtml(id)}</span><span>Route ${escapeHtml(id)}</span></span></button>`;
  }).join('') || `<div class="t-footnote t-secondary" style="padding:6px 12px;">Star routes to pin here</div>`;
}

function openPreferences() {
  openSheet('Preferences', 'Transit55 Settings', `
    <div class="list">
      <div class="list-row">
        <div><div class="t-body">Hide Ghost Buses</div><div class="t-footnote t-secondary">Hide scheduled trips without live GPS pings</div></div>
        <button id="pref-hide-ghost" class="switch" role="switch" aria-checked="${state.hideGhost}" aria-label="Hide Ghost Buses"></button>
      </div>
    </div>
    <div class="list-section-header" style="padding-left:0;">Auto-Refresh Interval</div>
    <div class="segmented" role="group" aria-label="Auto-refresh interval" style="width:100%;margin-bottom:18px;">
      ${[15, 30, 60, 0].map(sec => `<button data-set-refresh="${sec}" style="flex:1;" aria-pressed="${state.refreshInterval === sec}">${sec === 0 ? 'Paused' : `${sec}s`}</button>`).join('')}
    </div>
    <div class="list-section-header" style="padding-left:0;">Keyboard Shortcuts</div>
    <div class="list" style="margin-bottom:0;">
      <div class="list-row"><span>Focus Search</span><span class="kbd-hint">⌘K / /</span></div>
      <div class="list-row"><span>Switch Views</span><span class="kbd-hint">1 – 4</span></div>
      <div class="list-row"><span>Refresh Live Data</span><span class="kbd-hint">R</span></div>
    </div>
  `);
}

/* ---------- Search Typeahead ---------- */
let searchTimer = null;
searchInput.addEventListener('input', () => {
  state.routeFilter = searchInput.value;
  saveState();
  renderLive();
  if (fleetModelsCache[state.city]) renderFleet(fleetModelsCache[state.city]);

  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (q.length < 2) {
    searchDropdown.classList.add('hidden');
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/search/${state.city}?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const items = (data.suggestions || []).slice(0, 8);
      if (!items.length) {
        searchDropdown.classList.add('hidden');
        return;
      }
      searchDropdown.innerHTML = items.map(it => `
        <button class="search-item" type="button" data-sug-type="${escapeHtml(it.type)}" data-sug-data="${escapeHtml(it.data)}" data-sug-val="${escapeHtml(it.value)}">
          <span>${escapeHtml(it.value)}</span>
          <span class="t-caption-1 t-secondary">${escapeHtml(it.type)}</span>
        </button>`).join('');
      searchDropdown.classList.remove('hidden');
    } catch (_) {
      searchDropdown.classList.add('hidden');
    }
  }, 200);
});

/* ---------- Switching & Events ---------- */
function switchView(view) {
  if (!['live', 'fleet', 'blocks', 'saved'].includes(view)) return;
  state.view = view;
  saveState();
  $$('main section[id^="view-"]').forEach(sec => sec.classList.toggle('hidden', sec.id !== `view-${view}`));
  $$('.tab, .sidebar-item[data-view]').forEach(b => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (view === 'live' && map) setTimeout(() => map.invalidateSize(), 60);
  if (view === 'fleet') loadFleet();
  if (view === 'saved') renderSaved();
}

function switchCity(cityId) {
  if (!CITY_MAP[cityId]) return;
  clearMapSelection();
  state.city = cityId;
  state.garageFilter = 'all';
  state.routeFilter = '';
  searchInput.value = '';
  sidebarCity.value = cityId;
  toolbarCity.value = cityId;
  saveState();
  if (map) {
    const c = CITY_MAP[cityId];
    map.setView(c.center, c.zoom);
    routePolylineLayer?.clearLayers();
  }
  fetchLiveVehicles();
  fetchCTrain();
  fetchAlerts();
  renderSaved();
  if (state.view === 'fleet') loadFleet();
  showToast(`Switched to ${CITY_MAP[cityId].name}`);
}

function startTicker() {
  clearInterval(timerId);
  countdown = state.refreshInterval;
  $('#refresh-label').textContent = state.refreshInterval === 0 ? 'Paused' : `${countdown}s`;
  if (state.refreshInterval === 0) return;
  timerId = setInterval(() => {
    countdown -= 1;
    if (countdown <= 0) {
      countdown = state.refreshInterval;
      fetchLiveVehicles();
      fetchCTrain();
    }
    $('#refresh-label').textContent = `${countdown}s`;
  }, 1000);
}

sidebarCity.addEventListener('change', e => switchCity(e.target.value));
toolbarCity.addEventListener('change', e => switchCity(e.target.value));
garageSelect.addEventListener('change', e => { state.garageFilter = e.target.value; saveState(); renderLive(); });
$('#ctrain-toggle-btn')?.addEventListener('click', () => {
  state.showCTrain = !state.showCTrain;
  saveState();
  renderLive();
});
$('#alerts-btn')?.addEventListener('click', openAlertsSheet);
$('#refresh-btn').addEventListener('click', () => { countdown = state.refreshInterval; fetchLiveVehicles(); fetchCTrain(); });
$('#prefs-btn').addEventListener('click', openPreferences);
$('#locate-btn').addEventListener('click', () => {
  if (!navigator.geolocation || !map) return showToast('Geolocation unavailable');
  navigator.geolocation.getCurrentPosition(
    pos => {
      map.setView([pos.coords.latitude, pos.coords.longitude], 14);
      showToast('Centered on your location');
    },
    () => showToast('Location permission denied')
  );
});
$('#legend-btn').addEventListener('click', () => {
  openSheet('Map Key', 'Vehicle Adherence Colors', `
    <div class="list" style="margin-bottom:0;">
      <div class="list-row"><span><span class="pill pill--ontime">● On Time</span></span><span class="t-footnote t-secondary">Schedule adherence 0 min</span></div>
      <div class="list-row"><span><span class="pill pill--early">▲ Early</span></span><span class="t-footnote t-secondary">Ahead of schedule (+1m or more)</span></div>
      <div class="list-row"><span><span class="pill pill--late">■ Late</span></span><span class="t-footnote t-secondary">Behind schedule (-1m or more)</span></div>
      <div class="list-row"><span><span class="pill pill--unknown">◆ No Adherence</span></span><span class="t-footnote t-secondary">Added trip or adherence unavailable</span></div>
      <div class="list-row"><span><span class="pill pill--ghost">○ Ghost / Scheduled</span></span><span class="t-footnote t-secondary">Scheduled trip without live GPS</span></div>
    </div>
  `);
});
$('#sheet-close').addEventListener('click', closeSheet);
sheetBackdrop.addEventListener('click', e => { if (e.target === sheetBackdrop) closeSheet(); });
$('#reload-fleet-btn').addEventListener('click', () => loadFleet(true));
$('#load-blocks-btn').addEventListener('click', loadBlockExplorer);
$('#clear-filters-btn').addEventListener('click', () => {
  clearMapSelection();
  state.statusFilter = 'all';
  state.garageFilter = 'all';
  state.routeFilter = '';
  searchInput.value = '';
  $$('[data-status]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.status === 'all')));
  saveState();
  renderLive();
});
$('#clear-history-btn').addEventListener('click', () => { state.history = []; saveState(); renderSaved(); });

document.addEventListener('click', e => {
  if (!e.target.closest('.search-wrap')) searchDropdown.classList.add('hidden');

  const viewBtn = e.target.closest('[data-view]');
  if (viewBtn) return switchView(viewBtn.dataset.view);

  const stBtn = e.target.closest('[data-status]');
  if (stBtn) {
    state.statusFilter = stBtn.dataset.status;
    $$('[data-status]').forEach(b => b.setAttribute('aria-pressed', String(b === stBtn)));
    saveState();
    return renderLive();
  }

  const unitBtn = e.target.closest('[data-unit-id]');
  if (unitBtn) {
    const id = unitBtn.dataset.unitId;
    const v = livePayload.vehicles?.[id];
    if (v) return inspectVehicle({ id, ...v });
  }

  const tripBtn = e.target.closest('[data-open-trip]');
  if (tripBtn) return openTripSheet(tripBtn.dataset.openTrip);

  const blockBtn = e.target.closest('[data-open-block]');
  if (blockBtn) return openBlockSheet(blockBtn.dataset.openBlock);

  const fleetBtn = e.target.closest('[data-fleet-slug]');
  if (fleetBtn) return openFleetSeries(fleetBtn.dataset.fleetSlug, fleetBtn.dataset.fleetName);

  const busFilterBtn = e.target.closest('[data-filter-bus]');
  if (busFilterBtn) {
    state.routeFilter = busFilterBtn.dataset.filterBus;
    searchInput.value = state.routeFilter;
    closeSheet();
    switchView('live');
    return renderLive();
  }

  const jumpRoute = e.target.closest('[data-jump-route]');
  if (jumpRoute) {
    state.routeFilter = jumpRoute.dataset.jumpRoute;
    searchInput.value = state.routeFilter;
    closeSheet();
    switchView('live');
    return renderLive();
  }

  const favBtn = e.target.closest('[data-fav-route]');
  if (favBtn) return toggleFav('route', favBtn.dataset.favRoute, `Route ${favBtn.dataset.favRoute}`);

  const followBtn = e.target.closest('[data-follow-unit]');
  if (followBtn) {
    const uid = followBtn.dataset.followUnit;
    followedVehicleId = followedVehicleId === uid ? null : uid;
    followBtn.textContent = followedVehicleId ? 'Following' : 'Follow Bus';
    followBtn.className = `btn ${followedVehicleId ? 'btn--prominent' : 'btn--tinted'} btn--compact`;
    showToast(followedVehicleId ? 'Map camera locked onto vehicle' : 'Stopped following vehicle');
    return;
  }

  const ctrainBlocksBtn = e.target.closest('[data-open-ctrain-blocks]');
  if (ctrainBlocksBtn) {
    const r = ctrainBlocksBtn.dataset.openCtrainBlocks;
    $('#block-route-input').value = r;
    closeSheet();
    switchView('blocks');
    return loadBlockExplorer();
  }

  const copyBtn = e.target.closest('[data-copy-link]');
  if (copyBtn) {
    navigator.clipboard?.writeText(copyBtn.dataset.copyLink).catch(() => {});
    return showToast('Link copied to clipboard');
  }

  const applyFilter = e.target.closest('[data-apply-filter]');
  if (applyFilter) {
    state.routeFilter = applyFilter.dataset.applyFilter;
    searchInput.value = state.routeFilter;
    switchView('live');
    return renderLive();
  }

  const sug = e.target.closest('[data-sug-data]');
  if (sug) {
    const val = sug.dataset.sugData || sug.dataset.sugVal;
    state.routeFilter = val;
    searchInput.value = val;
    state.history = [val, ...state.history.filter(x => x !== val)].slice(0, 6);
    searchDropdown.classList.add('hidden');
    saveState();
    switchView('live');
    return renderLive();
  }

  if (e.target.closest('#pref-hide-ghost')) {
    state.hideGhost = !state.hideGhost;
    e.target.closest('#pref-hide-ghost').setAttribute('aria-checked', String(state.hideGhost));
    saveState();
    return renderLive();
  }

  const refBtn = e.target.closest('[data-set-refresh]');
  if (refBtn) {
    state.refreshInterval = Number(refBtn.dataset.setRefresh);
    refBtn.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === refBtn)));
    saveState();
    return startTicker();
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (sheetBackdrop.classList.contains('open')) return closeSheet();
    if (selectedVehicleId) return clearMapSelection();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return searchInput.focus(); }
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
  else if (e.key === '1') switchView('live');
  else if (e.key === '2') switchView('fleet');
  else if (e.key === '3') switchView('blocks');
  else if (e.key === '4') switchView('saved');
  else if (e.key.toLowerCase() === 'r') { countdown = state.refreshInterval; fetchLiveVehicles(); }
});

/* ---------- Boot ---------- */
initCitySelects();
$('#block-date-input').value = new Date().toISOString().slice(0, 10);
searchInput.value = state.routeFilter;
$$('[data-status]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.status === state.statusFilter)));
initMap();
switchView(state.view);
renderSaved();
fetchLiveVehicles();
fetchCTrain();
fetchAlerts();
startTicker();

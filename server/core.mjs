export const CITIES = [
  { id: 'calgary', name: 'Calgary', agency: 'Calgary Transit', center: [51.0447, -114.0719], zoom: 11 },
  { id: 'edmonton', name: 'Edmonton', agency: 'ETS / Regional', center: [53.5461, -113.4938], zoom: 11 },
  { id: 'hamilton', name: 'Hamilton', agency: 'HSR', center: [43.2557, -79.8711], zoom: 12 },
  { id: 'mississauga', name: 'Mississauga', agency: 'MiWay', center: [43.5890, -79.6441], zoom: 12 },
  { id: 'brampton', name: 'Brampton', agency: 'Brampton Transit', center: [43.7315, -79.7624], zoom: 12 },
  { id: 'saskatoon', name: 'Saskatoon', agency: 'Saskatoon Transit', center: [52.1332, -106.6700], zoom: 12 }
];

export const CITY_MAP = Object.fromEntries(CITIES.map(c => [c.id, c]));

export function isValidCity(city) {
  return Boolean(city && CITY_MAP[String(city).toLowerCase()]);
}

export function classifyVehicle(v) {
  if (!v || typeof v !== 'object') return 'unknown';
  if (String(v.Bus).toUpperCase() === 'NA') return 'ghost';
  if (String(v.Num).toUpperCase() === 'NA') return 'off';
  const rsa = Number(v.RSA);
  if (!Number.isFinite(rsa) || rsa === 999) return 'unknown';
  if (rsa === 0) return 'ontime';
  return rsa > 0 ? 'early' : 'late';
}

export function formatAdherence(v) {
  const cls = classifyVehicle(v);
  if (cls === 'ghost') return { cls, label: 'Ghost / Scheduled', icon: '○' };
  if (cls === 'off') return { cls, label: 'Not in Service', icon: '■' };
  if (cls === 'unknown') return { cls, label: 'No Adherence', icon: '◆' };
  const rsa = Number(v.RSA);
  if (cls === 'ontime') return { cls, label: 'On Time', icon: '●' };
  if (cls === 'early') return { cls, label: `${rsa}m Early`, icon: '▲' };
  return { cls, label: `${Math.abs(rsa)}m Late`, icon: '■' };
}

export function matchesVehicleFilter(v, filter = {}) {
  if (!v) return false;
  const cls = classifyVehicle(v);

  if (filter.hideGhost && cls === 'ghost') return false;

  if (filter.status && filter.status !== 'all') {
    if (filter.status === 'live' && cls === 'ghost') return false;
    else if (filter.status !== 'live' && cls !== filter.status) return false;
  }

  if (filter.garage && filter.garage !== 'all') {
    if (String(v.g || '').toUpperCase() !== String(filter.garage).toUpperCase()) return false;
  }

  if (filter.routeQuery && String(filter.routeQuery).trim() !== '') {
    const tokens = String(filter.routeQuery)
      .split(/[,\s]+/)
      .map(t => t.trim().toLowerCase())
      .filter(Boolean);
    const num = String(v.Num || '').toLowerCase();
    const route = String(v.Route || '').toLowerCase();
    const bus = String(v.Bus || '').toLowerCase();
    const model = String(v.Model || '').toLowerCase();
    const ok = tokens.some(t => num === t || num.startsWith(t) || route.includes(t) || bus === t || model.includes(t));
    if (!ok) return false;
  }

  return true;
}

export function computeFleetStats(vehiclesMap) {
  const stats = { total: 0, live: 0, ghost: 0, ontime: 0, early: 0, late: 0, unknown: 0, garages: [] };
  if (!vehiclesMap || typeof vehiclesMap !== 'object') return stats;
  const garageSet = new Set();

  for (const v of Object.values(vehiclesMap)) {
    if (!v || typeof v !== 'object') continue;
    stats.total += 1;
    const cls = classifyVehicle(v);
    if (cls === 'ghost') stats.ghost += 1;
    else stats.live += 1;
    if (cls === 'ontime') stats.ontime += 1;
    else if (cls === 'early') stats.early += 1;
    else if (cls === 'late') stats.late += 1;
    else if (cls === 'unknown') stats.unknown += 1;
    if (v.g && String(v.g).trim()) garageSet.add(String(v.g).trim().toUpperCase());
  }

  stats.garages = Array.from(garageSet).sort();
  return stats;
}

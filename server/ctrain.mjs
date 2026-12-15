/*
 * Calgary CTrain (Routes 201 Red Line & 202 Blue Line) station geometry & schedule interpolation.
 * Station coordinates sourced from City of Calgary Open Data (2axz-xm4q).
 */

export const RED_LINE_STATIONS = [
  { id: 'somerset', name: 'Somerset-Bridlewood', lat: 50.8990948, lon: -114.0690152 },
  { id: 'shawnessy', name: 'Shawnessy', lat: 50.9105797, lon: -114.07058 },
  { id: 'fishcreek', name: 'Fish Creek-Lacombe', lat: 50.9231683, lon: -114.0730706 },
  { id: 'canyon', name: 'Canyon Meadows', lat: 50.9359221, lon: -114.0698064 },
  { id: 'anderson', name: 'Anderson', lat: 50.9543233, lon: -114.074533 },
  { id: 'southland', name: 'Southland', lat: 50.9635778, lon: -114.0765747 },
  { id: 'heritage', name: 'Heritage', lat: 50.9779939, lon: -114.0742857 },
  { id: 'chinook', name: 'Chinook', lat: 50.9968146, lon: -114.0658228 },
  { id: '39ave', name: '39 Avenue', lat: 51.0175738, lon: -114.0613973 },
  { id: 'erlton', name: 'Erlton/Stampede', lat: 51.0320669, lon: -114.0589145 },
  { id: 'victoria', name: 'Victoria Park/Stampede', lat: 51.0385869, lon: -114.0583224 },
  { id: 'cityhall', name: 'City Hall', lat: 51.0463856, lon: -114.0570171 },
  { id: 'centre', name: 'Centre Street', lat: 51.0463775, lon: -114.0616824 },
  { id: '1st', name: '1st Street SW', lat: 51.046591, lon: -114.0641067 },
  { id: '3st', name: '3rd Street SW', lat: 51.0466197, lon: -114.0692767 },
  { id: '4st', name: '4th Street SW', lat: 51.0468434, lon: -114.0726819 },
  { id: '6st', name: '6th Street SW', lat: 51.0467799, lon: -114.0750991 },
  { id: '7st', name: '7th Street SW', lat: 51.0469946, lon: -114.0774393 },
  { id: '8st', name: '8th Street SW', lat: 51.0469265, lon: -114.0799704 },
  { id: 'sunnyside', name: 'Sunnyside', lat: 51.0562671, lon: -114.0844067 },
  { id: 'sait', name: 'SAIT/ACAD/Jubilee', lat: 51.0631403, lon: -114.0913273 },
  { id: 'lions', name: 'Lions Park', lat: 51.0650476, lon: -114.1036053 },
  { id: 'banff', name: 'Banff Trail', lat: 51.0709608, lon: -114.1155706 },
  { id: 'university', name: 'University', lat: 51.080009, lon: -114.1229235 },
  { id: 'brentwood', name: 'Brentwood', lat: 51.0870541, lon: -114.1318176 },
  { id: 'dalhousie', name: 'Dalhousie', lat: 51.1032905, lon: -114.1605397 },
  { id: 'crowfoot', name: 'Crowfoot', lat: 51.1224332, lon: -114.2065665 },
  { id: 'tuscany', name: 'Tuscany', lat: 51.1344773, lon: -114.2355742 }
];

export const BLUE_LINE_STATIONS = [
  { id: '69st', name: '69 Street SW', lat: 51.0376518, lon: -114.1876236 },
  { id: 'sirocco', name: 'Sirocco', lat: 51.0383864, lon: -114.1690585 },
  { id: '45st', name: '45 Street SW', lat: 51.0379672, lon: -114.154209 },
  { id: 'westbrook', name: 'Westbrook', lat: 51.0402039, lon: -114.1363761 },
  { id: 'shaganappi', name: 'Shaganappi Point', lat: 51.0416902, lon: -114.1250215 },
  { id: 'sunalta', name: 'Sunalta', lat: 51.0448249, lon: -114.0991489 },
  { id: 'kerby', name: 'Downtown West-Kerby', lat: 51.0472401, lon: -114.0872629 },
  { id: '8st', name: '8th Street SW', lat: 51.0469265, lon: -114.0799704 },
  { id: '7st', name: '7th Street SW', lat: 51.0469946, lon: -114.0774393 },
  { id: '6st', name: '6th Street SW', lat: 51.0467799, lon: -114.0750991 },
  { id: '4st', name: '4th Street SW', lat: 51.0468434, lon: -114.0726819 },
  { id: '3st', name: '3rd Street SW', lat: 51.0466197, lon: -114.0692767 },
  { id: '1st', name: '1st Street SW', lat: 51.046591, lon: -114.0641067 },
  { id: 'centre', name: 'Centre Street', lat: 51.0463775, lon: -114.0616824 },
  { id: 'cityhall', name: 'City Hall', lat: 51.0463856, lon: -114.0570171 },
  { id: 'bridgeland', name: 'Bridgeland', lat: 51.0490565, lon: -114.0403918 },
  { id: 'zoo', name: 'Zoo', lat: 51.047376, lon: -114.0248703 },
  { id: 'barlow', name: 'Barlow/Max Bell', lat: 51.0455025, lon: -114.0066275 },
  { id: 'franklin', name: 'Franklin', lat: 51.0475399, lon: -113.9939105 },
  { id: 'marlborough', name: 'Marlborough', lat: 51.0584328, lon: -113.9817305 },
  { id: 'rundle', name: 'Rundle', lat: 51.075867, lon: -113.9817394 },
  { id: 'whitehorn', name: 'Whitehorn', lat: 51.0859625, lon: -113.9817569 },
  { id: 'mcknight', name: 'McKnight-Westwinds', lat: 51.1092308, lon: -113.9756671 },
  { id: 'martindale', name: 'Martindale', lat: 51.1177121, lon: -113.9679166 },
  { id: 'saddletowne', name: 'Saddletowne', lat: 51.1257215, lon: -113.9481678 }
];

/**
 * Parse strings like "December 15, 2026, 4:25 am" into epoch ms (using local/Mountain components).
 */
export function parseVisTimeToMinutes(str) {
  const m = String(str || '').match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (!m) return null;
  let hh = Number(m[1]) % 12;
  const mm = Number(m[2]);
  if (m[3].toLowerCase() === 'pm') hh += 12;
  return hh * 60 + mm;
}

export function getCalgaryMinutesNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);
  const hh = Number(parts.find(p => p.type === 'hour')?.value || 0) % 24;
  const mm = Number(parts.find(p => p.type === 'minute')?.value || 0);
  return {
    minutes: hh * 60 + mm,
    dateStr: new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Edmonton',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date)
  };
}

function bearingDeg(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const dLon = (lon2 - lon1) * r;
  const y = Math.sin(dLon) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos(dLon);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

/**
 * Interpolate an active CTrain trip position along ordered station waypoints.
 */
export function interpolateCTrainTrip(routeNum, trip, nowMin) {
  const startMin = parseVisTimeToMinutes(trip.start);
  let endMin = parseVisTimeToMinutes(trip.end);
  if (startMin === null || endMin === null) return null;
  if (endMin < startMin) endMin += 1440;
  let cur = nowMin;
  if (cur < startMin && startMin - cur > 720) cur += 1440;
  if (cur < startMin || cur > endMin || endMin === startMin) return null;

  const baseStations = routeNum === '201' ? RED_LINE_STATIONS : BLUE_LINE_STATIONS;
  const labelUpper = String(trip.label || '').toUpperCase();
  const reverse = routeNum === '201'
    ? /SOMERSET|ANDERSON|SOUTH|CANYON/.test(labelUpper)
    : /69\s*ST|WEST|SUNALTA|DOWNTOWN/.test(labelUpper);

  const pts = reverse ? [...baseStations].reverse() : baseStations;
  const progress = Math.max(0, Math.min(1, (cur - startMin) / (endMin - startMin)));
  const scaled = progress * (pts.length - 1);
  const idx = Math.min(pts.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = pts[idx];
  const b = pts[idx + 1];

  return {
    id: `ctrain-${routeNum}-${trip.id}`,
    Bus: 'LRT',
    Num: routeNum,
    Route: String(trip.label || '').replace(/\s+\d{1,2}:\d{2}.*$/, '').trim() || (routeNum === '201' ? 'Red Line' : 'Blue Line'),
    Lat: a.lat + (b.lat - a.lat) * frac,
    Lon: a.lon + (b.lon - a.lon) * frac,
    Bearing: bearingDeg(a.lat, a.lon, b.lat, b.lon),
    Trip: String(trip.tripId || trip.id),
    Block: String(trip.group || ''),
    Model: 'CTrain LRV (Schedule-Interpolated)',
    RSA: 0,
    isCTrain: true,
    nextStation: b.name,
    progressPct: Math.round(progress * 100)
  };
}

export function buildMergedStations() {
  const byId = new Map();
  for (const s of RED_LINE_STATIONS) {
    byId.set(s.id, { ...s, lines: ['201'] });
  }
  for (const s of BLUE_LINE_STATIONS) {
    if (byId.has(s.id)) byId.get(s.id).lines.push('202');
    else byId.set(s.id, { ...s, lines: ['202'] });
  }
  return Array.from(byId.values());
}

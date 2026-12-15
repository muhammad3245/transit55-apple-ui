/*
 * Lightweight zero-dependency GTFS-RT Service Alerts protobuf decoder.
 * Extracts FeedEntity -> Alert header, description, effect, and affected route IDs.
 */

function readVarint(buf, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const byte = BigInt(buf[pos++]);
    result |= (byte & 0x7fn) << shift;
    if ((byte & 0x80n) === 0n) return { val: Number(result), next: pos };
    shift += 7n;
  }
  return { val: 0, next: buf.length };
}

function skipField(buf, pos, wireType) {
  if (wireType === 0) return readVarint(buf, pos).next;
  if (wireType === 1) return Math.min(buf.length, pos + 8);
  if (wireType === 2) {
    const { val, next } = readVarint(buf, pos);
    return Math.min(buf.length, next + val);
  }
  if (wireType === 5) return Math.min(buf.length, pos + 4);
  return buf.length;
}

function readFields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    const { val: tag, next } = readVarint(buf, pos);
    pos = next;
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 0) break;
    if (wire === 2) {
      const lenInfo = readVarint(buf, pos);
      const start = lenInfo.next;
      const end = Math.min(buf.length, start + lenInfo.val);
      out.push({ field, wire, data: buf.subarray(start, end) });
      pos = end;
    } else if (wire === 0) {
      const v = readVarint(buf, pos);
      out.push({ field, wire, val: v.val });
      pos = v.next;
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  return out;
}

function decodeTranslatedString(buf) {
  for (const f of readFields(buf)) {
    if (f.field === 1 && f.data) {
      for (const t of readFields(f.data)) {
        if (t.field === 1 && t.data) return t.data.toString('utf8');
      }
    }
  }
  return '';
}

function stripHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EFFECTS = {
  1: 'NO_SERVICE',
  2: 'REDUCED_SERVICE',
  3: 'SIGNIFICANT_DELAYS',
  4: 'DETOUR',
  5: 'ADDITIONAL_SERVICE',
  6: 'MODIFIED_SERVICE',
  7: 'OTHER_EFFECT',
  8: 'UNKNOWN_EFFECT',
  9: 'STOP_MOVED'
};

export function decodeGtfsRtAlerts(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const alerts = [];

  for (const top of readFields(buf)) {
    if (top.field !== 2 || !top.data) continue; // FeedEntity
    let id = '';
    let alertBuf = null;
    for (const ent of readFields(top.data)) {
      if (ent.field === 1 && ent.data) id = ent.data.toString('utf8');
      if (ent.field === 5 && ent.data) alertBuf = ent.data;
    }
    if (!alertBuf) continue;

    const routes = new Set();
    let header = '';
    let description = '';
    let effect = 'ALERT';

    for (const af of readFields(alertBuf)) {
      if (af.field === 5 && af.data) {
        // informed_entity: field 5 = route_id
        for (const ie of readFields(af.data)) {
          if (ie.field === 5 && ie.data) routes.add(ie.data.toString('utf8'));
        }
      } else if (af.field === 7 && typeof af.val === 'number') {
        effect = EFFECTS[af.val] || 'ALERT';
      } else if (af.field === 10 && af.data) {
        header = stripHtml(decodeTranslatedString(af.data));
      } else if (af.field === 11 && af.data) {
        description = stripHtml(decodeTranslatedString(af.data));
      }
    }

    if (header || description) {
      alerts.push({
        id: id || String(alerts.length + 1),
        routes: Array.from(routes),
        effect,
        header: header || description.slice(0, 90),
        description
      });
    }
  }
  return alerts;
}

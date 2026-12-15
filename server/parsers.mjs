function stripTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBusesIndexHtml(html, city) {
  const models = [];
  const sections = String(html || '').split(/<div[^>]*class="[^"]*top attached segment[^"]*"[^>]*>/i).slice(1);

  for (const sec of sections) {
    const splitIdx = sec.search(/<div[^>]*class="[^"]*bottom attached segment[^"]*"[^>]*>/i);
    if (splitIdx === -1) continue;
    const headerHtml = sec.slice(0, splitIdx);
    const listHtml = sec.slice(splitIdx);
    const hdrMatch = headerHtml.match(/<div[^>]*class="[^"]*small header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const seriesName = hdrMatch ? stripTags(hdrMatch[1]) : stripTags(headerHtml);

    const itemRegex = /<a[^>]+href="([^"]*\/buses\/([^"]+))"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = itemRegex.exec(listHtml)) !== null) {
      const href = m[1];
      const slug = m[2];
      const body = m[3];
      const yearMatch = body.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
      const year = yearMatch ? stripTags(yearMatch[1]) : '';
      const activeMatch = body.match(/<span[^>]*class="[^"]*t55[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const activeText = activeMatch ? stripTags(activeMatch[1]) : '';
      const rangeMatch = body.match(/<span[^>]*style="[^"]*float:\s*right[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const fleetRange = rangeMatch ? stripTags(rangeMatch[1]) : '';
      const displayName = [year, seriesName].filter(Boolean).join(' ') || stripTags(body);
      models.push({
        city,
        slug,
        href,
        name: displayName,
        activeText,
        fleetRange
      });
    }
  }

  if (models.length === 0) {
    const itemRegex = /<a[^>]+href="([^"]*\/buses\/([^"]+))"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = itemRegex.exec(html)) !== null) {
      const href = m[1];
      const slug = m[2];
      const body = m[3];
      const activeMatch = body.match(/<span[^>]*class="[^"]*t55[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const activeText = activeMatch ? stripTags(activeMatch[1]) : '';
      const rightMatch = body.match(/<div[^>]*class="[^"]*right floated[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      const fleetRange = rightMatch ? stripTags(rightMatch[1]) : '';
      const cleaned = stripTags(
        body
          .replace(/<span[^>]*class="[^"]*t55[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
          .replace(/<div[^>]*class="[^"]*right floated[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '')
      );
      if (cleaned) models.push({ city, slug, href, name: cleaned, activeText, fleetRange });
    }
  }
  return models;
}

export function parseBusModelHtml(html) {
  const units = [];
  const rowRegex = /<a[^>]+href=['"]([^'"]*\/bus\/([^'"/?]+))['"][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rowRegex.exec(html)) !== null) {
    const id = m[2];
    const body = m[3];
    const labelMatch = body.match(/<div[^>]*class=['"][^'"]*ui[^'"]*label[^'"]*['"][^>]*>([\s\S]*?)<\/div>/i);
    const badge = labelMatch ? stripTags(labelMatch[1]) : '';
    const text = stripTags(body);
    units.push({ id, badge, summary: text });
  }
  const titleMatch = html.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/i);
  return {
    title: titleMatch ? stripTags(titleMatch[1]) : 'Fleet Model',
    units
  };
}

export function parseTripHtml(html) {
  const stops = [];
  const rowRegex = /<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi;
  let m;
  while ((m = rowRegex.exec(html)) !== null) {
    const id = stripTags(m[1]);
    const name = stripTags(m[2]);
    const time = stripTags(m[3]);
    if (id || name || time) stops.push({ id, name, time });
  }
  const titleMatch = html.match(/<h[12][^>]*class="[^"]*ui[^"]*header[^"]*"[^>]*>([\s\S]*?)<\/h[12]>/i);
  return {
    title: titleMatch ? stripTags(titleMatch[1]) : 'Trip Schedule',
    stops
  };
}

export function parseBlockHtml(html) {
  const trips = [];
  const tripRegex = /<a[^>]+href=['"]([^'"]*\/trip\/([^'"/?]+))['"][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = tripRegex.exec(html)) !== null) {
    const id = m[2];
    const active = /active|#d0e9c6|color:\s*green/i.test(m[0]);
    trips.push({
      id,
      active,
      label: stripTags(m[3])
    });
  }
  const titleMatch = html.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/i);
  return {
    title: titleMatch ? stripTags(titleMatch[1]) : 'Block Schedule',
    trips
  };
}

/**
 * Extract vis.js DataSet arrays embedded in /<city>/block_explorer?id=<route>&date=<date>.
 */
export function parseBlockExplorerHtml(html) {
  const groups = [];
  const items = [];

  // Match `var groups = new vis.DataSet([...])` or `groups = [...]`
  const groupsMatch = html.match(/groups\s*=\s*(?:new\s+vis\.DataSet\s*\()?\s*(\[[\s\S]*?\])\s*\)?\s*;/i);
  const itemsMatch = html.match(/(?:var\s+)?(?:items|trips)\s*=\s*(?:new\s+vis\.DataSet\s*\()?\s*(\[[\s\S]*?\])\s*\)?\s*;/i);

  function safeParseJsArray(raw) {
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch (_) {
      try {
        // Handle unquoted keys / single-quoted strings common in inline vis.js scripts
        const normalized = raw
          .replace(/,\s*([}\]])/g, '$1')
          .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
          .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, s) => JSON.stringify(s));
        return JSON.parse(normalized);
      } catch (_2) {
        return [];
      }
    }
  }

  for (const g of safeParseJsArray(groupsMatch?.[1])) {
    const linkMatch = String(g.content || '').match(/href="[^"]*\/block\/([^"/?]+)/i);
    groups.push({
      id: g.id,
      blockId: linkMatch ? linkMatch[1] : String(g.id),
      label: stripTags(g.content || g.id)
    });
  }

  for (const it of safeParseJsArray(itemsMatch?.[1])) {
    const tripMatch = String(it.content || it.title || '').match(/trip\/([^"/?]+)/i);
    items.push({
      id: it.id,
      group: it.group,
      start: it.start,
      end: it.end,
      label: stripTags(it.content || ''),
      title: stripTags(it.title || it.content || ''),
      className: it.className || '',
      style: it.style || '',
      tripId: tripMatch ? tripMatch[1] : (it.id ? String(it.id) : null)
    });
  }

  return { groups, items };
}

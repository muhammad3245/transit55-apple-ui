import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidCity,
  classifyVehicle,
  formatAdherence,
  matchesVehicleFilter,
  computeFleetStats
} from '../server/core.mjs';
import {
  parseBusesIndexHtml,
  parseBusModelHtml,
  parseTripHtml,
  parseBlockHtml,
  parseBlockExplorerHtml
} from '../server/parsers.mjs';
import vercelHandler from '../api/handler.mjs';
import { parseVisTimeToMinutes, interpolateCTrainTrip, buildMergedStations } from '../server/ctrain.mjs';
import { decodeGtfsRtAlerts } from '../server/gtfs-alerts.mjs';

test('core city validation covers all 6 Canadian cities', () => {
  for (const c of ['calgary', 'edmonton', 'hamilton', 'mississauga', 'brampton', 'saskatoon']) {
    assert.equal(isValidCity(c), true);
  }
  assert.equal(isValidCity('toronto'), false);
});

test('classifyVehicle & formatAdherence handle ghost, off, ontime, early, late, unknown', () => {
  assert.equal(classifyVehicle({ Bus: 'NA', Num: '301', RSA: 0 }), 'ghost');
  assert.equal(formatAdherence({ Bus: 'NA', Num: '301', RSA: 0 }).label, 'Ghost / Scheduled');
  assert.equal(formatAdherence({ Bus: '8412', Num: '301', RSA: 0 }).label, 'On Time');
  assert.equal(formatAdherence({ Bus: '8412', Num: '301', RSA: 3 }).label, '3m Early');
  assert.equal(formatAdherence({ Bus: '8412', Num: '301', RSA: -7 }).label, '7m Late');
  assert.equal(formatAdherence({ Bus: '8412', Num: '301', RSA: 999 }).label, 'No Adherence');
});

test('matchesVehicleFilter & computeFleetStats filter and aggregate accurately', () => {
  const map = {
    '1340': { Bus: '1340', Num: '164', Route: 'Aspen Summit', g: 'SG', RSA: 0, Model: 'Arboc' },
    'g1':   { Bus: 'NA',   Num: '301', Route: 'MAX Orange',   g: 'VP', RSA: 0 },
    '8155': { Bus: '8155', Num: '3',   Route: 'Sandstone',    g: 'AG', RSA: -6 }
  };
  const stats = computeFleetStats(map);
  assert.equal(stats.total, 3);
  assert.equal(stats.live, 2);
  assert.equal(stats.ghost, 1);
  assert.equal(stats.ontime, 1);
  assert.equal(stats.late, 1);
  assert.deepEqual(stats.garages, ['AG', 'SG', 'VP']);

  assert.equal(Object.values(map).filter(v => matchesVehicleFilter(v, { hideGhost: true })).length, 2);
  assert.equal(Object.values(map).filter(v => matchesVehicleFilter(v, { status: 'late' })).length, 1);
  assert.equal(Object.values(map).filter(v => matchesVehicleFilter(v, { garage: 'sg' })).length, 1);
  assert.equal(Object.values(map).filter(v => matchesVehicleFilter(v, { routeQuery: '301, 164' })).length, 2);
});

test('HTML parsers extract buses, trips, blocks, and block explorer DataSets', () => {
  const busesHtml = `
    <div class="ui list selection">
      <a class="item content" href="/calgary/buses/2023_Arboc_Freedom-45">
        <div class="right floated">1340-1345</div>
        2023 Arboc Freedom <span class="t55">3 active</span>
      </a>
    </div>`;
  const models = parseBusesIndexHtml(busesHtml, 'calgary');
  assert.equal(models.length, 1);
  assert.equal(models[0].slug, '2023_Arboc_Freedom-45');
  assert.equal(models[0].activeText, '3 active');
  assert.equal(models[0].fleetRange, '1340-1345');

  const modelDetail = parseBusModelHtml(`<h1>2023 Arboc</h1><a class="item" href="/calgary/bus/1340"><div class="ui label">SG</div>1340 Route 164</a>`);
  assert.equal(modelDetail.units[0].id, '1340');
  assert.equal(modelDetail.units[0].badge, 'SG');

  const trip = parseTripHtml(`<h2 class="ui header">Trip 756</h2><table><tr><td>5512</td><td>Centre St</td><td>08:15</td></tr></table>`);
  assert.equal(trip.stops[0].id, '5512');
  assert.equal(trip.stops[0].time, '08:15');

  const block = parseBlockHtml(`<h2>Block 7210504</h2><a class="item active" href="/calgary/trip/75675542">164 Aspen 08:10</a>`);
  assert.equal(block.trips[0].id, '75675542');
  assert.equal(block.trips[0].active, true);

  const explorerHtml = `
    <script>
      var groups = new vis.DataSet([{id: 1, content: '<a href="/calgary/block/7210504">7210504</a>'}]);
      var items = new vis.DataSet([{id: 10, group: 1, start: '2026-12-15 08:00', end: '2026-12-15 08:40', content: '<a href="/calgary/trip/75675542">164</a>', style: 'background-color: green'}]);
    </script>`;
  const parsed = parseBlockExplorerHtml(explorerHtml);
  assert.equal(parsed.groups[0].blockId, '7210504');
  assert.equal(parsed.items[0].tripId, '75675542');
});

test('Vercel serverless handler routes rewritten /api/cities and /shared/core.mjs', async () => {
  function mockRes() {
    let statusCode = 0;
    let body = '';
    const headers = {};
    return {
      writeHead(s, h) { statusCode = s; Object.assign(headers, h || {}); },
      end(chunk) { body += chunk ? String(chunk) : ''; },
      result: () => ({ statusCode, headers, body })
    };
  }

  const r1 = mockRes();
  await vercelHandler({ url: '/api/handler?__path=/api/cities', headers: { host: 'example.vercel.app' } }, r1);
  assert.equal(r1.result().statusCode, 200);
  assert.equal(JSON.parse(r1.result().body).cities.length, 6);

  const r2 = mockRes();
  await vercelHandler({ url: '/api/handler?__path=/shared/core.mjs', headers: { host: 'example.vercel.app' } }, r2);
  assert.equal(r2.result().statusCode, 200);
  assert.ok(r2.result().body.includes('export const CITIES'));
});

test('CTrain schedule interpolation locates active Red and Blue Line trains cleanly', () => {
  assert.equal(parseVisTimeToMinutes('December 15, 2026, 4:25 am'), 265);
  assert.equal(parseVisTimeToMinutes('December 15, 2026, 5:10 pm'), 1030);
  const train = interpolateCTrainTrip('201', {
    id: '73886748',
    group: '7106411',
    start: 'December 15, 2026, 4:25 am',
    end: 'December 15, 2026, 5:22 am',
    label: 'TUSCANY 4:25-5:22'
  }, 293);
  assert.ok(train);
  assert.equal(train.Num, '201');
  assert.equal(train.isCTrain, true);
  assert.ok(train.Lat > 50.89 && train.Lat < 51.14);
  assert.ok(buildMergedStations().length >= 44);
});

test('GTFS-RT alert decoder extracts FeedEntity header and route IDs from protobuf bytes', () => {
  const txt = Buffer.from('Route 1 detour', 'utf8');
  const trans = Buffer.concat([Buffer.from([0x0a, txt.length]), txt]);
  const transStr = Buffer.concat([Buffer.from([0x0a, trans.length]), trans]);
  const routeId = Buffer.from('1', 'utf8');
  const ie = Buffer.concat([Buffer.from([0x2a, routeId.length]), routeId]);
  const alertMsg = Buffer.concat([
    Buffer.from([0x2a, ie.length]), ie,
    Buffer.from([0x38, 0x04]),
    Buffer.from([0x52, transStr.length]), transStr
  ]);
  const ent = Buffer.concat([Buffer.from([0x0a, 1, 0x31]), Buffer.from([0x2a, alertMsg.length]), alertMsg]);
  const feed = Buffer.concat([Buffer.from([0x12, ent.length]), ent]);
  const decoded = decodeGtfsRtAlerts(feed);
  assert.equal(decoded.length, 1);
  assert.deepEqual(decoded[0].routes, ['1']);
  assert.equal(decoded[0].effect, 'DETOUR');
  assert.equal(decoded[0].header, 'Route 1 detour');
});

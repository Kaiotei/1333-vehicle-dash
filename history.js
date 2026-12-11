/* Vehicle Dash logbook: every engine-on session becomes a trip with 1 Hz telemetry, stored in
   IndexedDB on this device. Trips feed long-term trends (fuel trims, coolant, resting battery). */

const NAME = 'vdash', VER = 1;
const KEYS = ['speed', 'rpm', 'coolant', 'volts', 'stft', 'ltft', 'map', 'load', 'throttle', 'iat'];

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export function createHistory() {
  let db = null, trip = null, offFor = 0, lastSave = 0, restV = null;
  const ready = new Promise(res => {
    try {
      const o = indexedDB.open(NAME, VER);
      o.onupgradeneeded = () => {
        const d = o.result;
        d.createObjectStore('trips', { keyPath: 'id' });
        const s = d.createObjectStore('samples', { keyPath: ['trip', 't'] });
        s.createIndex('trip', 'trip');
      };
      o.onsuccess = () => { db = o.result; res(true); };
      o.onerror = () => res(false);
    } catch (e) { res(false); }
  });

  function put(store, v) {
    if (!db) return;
    try { db.transaction(store, 'readwrite').objectStore(store).put(v); } catch (e) { /* quota or closed */ }
  }

  function start(now, live) {
    trip = { id: now, start: now, end: now, miles: 0, secs: 0, idle: 0, maxSpeed: 0, maxRpm: 0,
      coolMax: null, voltsMin: null, voltsMax: null, restV: restV, trimSum: 0, trimN: 0, idleCoolSum: 0, idleCoolN: 0, warm: false, codes: [] };
  }
  function finish() {
    if (!trip) return;
    if (trip.secs < 20) { trip = null; return; }     // ignore blips
    put('trips', trip); trip = null;
  }

  /* Called once a second with the latest values (already tire-corrected). */
  function tick(live, fresh) {
    const now = Date.now();
    const running = fresh && (live.rpm || 0) > 350;
    if (fresh && (live.rpm || 0) < 100 && live.volts != null) restV = live.volts;
    if (running && !trip) start(now, live);
    if (!trip) return;
    if (!running) { offFor++; if (offFor > 120) finish(); return; }
    offFor = 0;
    const s = live.speed || 0;
    trip.end = now; trip.secs++;
    trip.miles += s / 3600;
    if (s < 1) trip.idle++;
    trip.maxSpeed = Math.max(trip.maxSpeed, s);
    trip.maxRpm = Math.max(trip.maxRpm, live.rpm || 0);
    if (live.coolant != null) {
      trip.coolMax = Math.max(trip.coolMax == null ? -1e9 : trip.coolMax, live.coolant);
      if (live.coolant > 180) trip.warm = true;
      if (live.coolant > 180 && s < 1) { trip.idleCoolSum += live.coolant; trip.idleCoolN++; }
    }
    if (live.volts != null) {
      trip.voltsMin = Math.min(trip.voltsMin == null ? 1e9 : trip.voltsMin, live.volts);
      trip.voltsMax = Math.max(trip.voltsMax == null ? -1e9 : trip.voltsMax, live.volts);
    }
    if (trip.warm && /Closed/.test(live.fuelsys || '') && live.ltft != null) { trip.trimSum += (live.stft || 0) + live.ltft; trip.trimN++; }
    const smp = { trip: trip.id, t: now };
    KEYS.forEach(k => { if (live[k] != null) smp[k] = Math.round(live[k] * 10) / 10; });
    put('samples', smp);
    if (now - lastSave > 15000) { put('trips', Object.assign({}, trip)); lastSave = now; }
  }

  function noteCodes(codes) { if (trip) codes.forEach(c => { if (trip.codes.indexOf(c) < 0) trip.codes.push(c); }); }

  async function trips() {
    await ready; if (!db) return [];
    const all = await req(db.transaction('trips').objectStore('trips').getAll());
    if (trip) all.push(trip);
    return all.sort((a, b) => b.start - a.start);
  }
  async function samples(id) {
    await ready; if (!db) return [];
    return req(db.transaction('samples').objectStore('samples').index('trip').getAll(id));
  }
  async function exportAll() {
    const t = await trips();
    return { trips: t };
  }

  addEventListener('pagehide', () => { if (trip) put('trips', Object.assign({}, trip)); });
  return { ready, tick, noteCodes, trips, samples, exportAll, get current() { return trip; } };
}

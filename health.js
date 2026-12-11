/* Vehicle Dash - health engine.
   maintenance(): factory schedule vs odometer, date and service log.
   LiveMonitor: rules over the live OBD stream.
   dtcIssues(): trouble codes as plain-English issues.
   Levels: ok < info < warn < bad. */

import { SCHEDULE, DTC, DTC_SYSTEM } from './vehicle-data.js?v=1';

export const RANK = { ok: 0, info: 1, warn: 2, bad: 3 };
const DAY = 864e5;

function addMonths(d, m) { var x = new Date(d); x.setMonth(x.getMonth() + m); return x; }

/* Most recent log entry that covers a schedule item. */
function lastService(log, id) {
  var best = null;
  log.forEach(function (e) {
    if ((e.covers || []).indexOf(id) < 0) return;
    if (!best || (e.date || '') > (best.date || '')) best = e;
  });
  return best;
}

export function maintenance(odo, log) {
  var now = Date.now();
  return SCHEDULE.map(function (s) {
    var last = lastService(log, s.id);
    var r = { id: s.id, zone: s.zone, title: s.name, spec: s.spec, last: last, level: 'info', due: 'No service on record - log it in Service' };
    if (!last) return r;
    var fr = [], parts = [];
    if (s.miles && last.miles != null && odo != null) {
      var left = last.miles + s.miles - odo;
      fr.push(left / s.miles);
      parts.push(left < 0 ? Math.round(-left).toLocaleString() + ' mi over' : Math.round(left).toLocaleString() + ' mi left');
    }
    if (s.months && last.date) {
      var dueAt = addMonths(new Date(last.date + 'T12:00:00'), s.months).getTime();
      var days = Math.round((dueAt - now) / DAY);
      fr.push(days / (s.months * 30.4));
      parts.push(days < 0 ? -days + ' days over' : days + ' days left');
    }
    if (!fr.length) { r.level = 'ok'; r.due = 'Logged - add date/miles to track the interval'; return r; }
    var f = Math.min.apply(null, fr);
    r.frac = f;
    r.level = f < 0 ? 'bad' : f < 0.15 ? 'warn' : 'ok';
    r.due = parts.join(' · ');
    return r;
  });
}

/* ---- DTCs ---------------------------------------------------------------- */
function dtcZone(c) {
  if (/^P(0117|0118|0125|1281|1491)/.test(c)) return 'cooling';
  if (/^P(1594|1682|0600|0601)/.test(c)) return 'electrical';
  if (/^P(07|08|09|17|1899)/.test(c)) return 'drivetrain';
  if (/^P04[23]/.test(c)) return 'exhaust';
  if (/^P0500/.test(c)) return 'drivetrain';
  if (/^C/.test(c)) return 'brakes';
  if (/^B/.test(c)) return 'body';
  return 'engine';
}

export function describeDTC(c) {
  return DTC[c] || (DTC_SYSTEM[c.slice(0, 3)] || DTC_SYSTEM[c.slice(0, 2)] || DTC_SYSTEM[c[0]] || 'Unknown') + ' fault';
}

export function dtcIssues(d) {
  if (!d) return [];
  var out = d.codes.map(function (c) {
    return { zone: dtcZone(c), level: 'bad', title: c + ' · ' + describeDTC(c), text: 'Stored code' + (d.mil ? ', check-engine light on.' : '.'), src: 'dtc' };
  });
  d.pending.forEach(function (c) {
    if (d.codes.indexOf(c) >= 0) return;
    out.push({ zone: dtcZone(c), level: 'warn', title: c + ' · ' + describeDTC(c), text: 'Pending - seen once, not confirmed yet.', src: 'dtc' });
  });
  return out;
}

/* ---- Live rules ---------------------------------------------------------- */
export class LiveMonitor {
  constructor() { this.reset(); }

  reset() {
    this.v = {}; this.hist = {}; this.issues = {};
    this.runStart = null; this.dropouts = 0;
  }

  push(key, val) {
    var now = Date.now();
    this.v[key] = val;
    var h = this.hist[key] || (this.hist[key] = []);
    h.push([now, val]);
    while (h.length && now - h[0][0] > 600000) h.shift();
    if (key === 'rpm') {
      if (val > 400 && !this.runStart) this.runStart = now;
      if (val < 200) this.runStart = null;
    }
    if (key === 'rpm' && val < 300 && (this.v.speed || 0) > 10) {
      this.dropouts++;
      this.set('dropout', 'bad', 'engine', 'RPM signal dropped while moving',
        this.dropouts + ' dropout(s) this session. A failing crankshaft position sensor is the usual cause.');
    }
  }

  set(id, level, zone, title, text) { this.issues[id] = { id: id, level: level, zone: zone, title: title, text: text, src: 'live' }; }
  clear(id) { delete this.issues[id]; }

  /* Values from the last `ms` milliseconds. */
  recent(key, ms) {
    var now = Date.now();
    return (this.hist[key] || []).filter(function (p) { return now - p[0] <= ms; }).map(function (p) { return p[1]; });
  }

  evaluate() {
    var v = this.v, now = Date.now();
    var running = (v.rpm || 0) > 400, runFor = this.runStart ? (now - this.runStart) / 1000 : 0;
    var warm = (v.coolant || 0) > 170;
    var closed = /Closed/.test(v.fuelsys || '');
    var avg = function (a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; };

    // Coolant
    if (v.coolant > 235) this.set('hot', 'bad', 'cooling', 'Overheating', Math.round(v.coolant) + '°F. Pull over and let it idle with heat on full; shut off if it keeps climbing.');
    else if (v.coolant > 222) this.set('hot', 'warn', 'cooling', 'Running hot', Math.round(v.coolant) + '°F (normal 195-215). Check coolant level and fan clutch.');
    else this.clear('hot');

    if (running && runFor > 900 && v.coolant != null && v.coolant < 180) this.set('tstat', 'warn', 'cooling', 'Thermostat stuck open?', 'Still ' + Math.round(v.coolant) + '°F after 15 min running. Weak heat and poor mileage follow.');
    else if (warm) this.clear('tstat');

    // Fan clutch pattern: hot when slow, fine when moving
    var idleT = [], cruiseT = [], spd = this.hist.speed || [], cool = this.hist.coolant || [];
    cool.forEach(function (c) {
      var s = spd.filter(function (p) { return Math.abs(p[0] - c[0]) < 3000; })[0];
      if (!s) return;
      if (s[1] < 8) idleT.push(c[1]); else if (s[1] > 40) cruiseT.push(c[1]);
    });
    var ia = avg(idleT), ca = avg(cruiseT);
    if (idleT.length > 8 && cruiseT.length > 8 && ia > 212 && ia - ca > 10) this.set('fan', 'warn', 'cooling', 'Weak fan clutch likely', 'Idle ' + Math.round(ia) + '°F vs cruising ' + Math.round(ca) + '°F. Airflow at low speed is short.');

    // Charging
    if (v.volts != null) {
      if (running && runFor > 20) {
        if (v.volts > 15.0) this.set('volt', 'bad', 'electrical', 'Overcharging', v.volts.toFixed(1) + ' V running. Regulator fault (PCM controlled) - can boil the battery.');
        else if (v.volts < 12.6) this.set('volt', 'bad', 'electrical', 'Not charging', v.volts.toFixed(1) + ' V running. Alternator, belt or ground.');
        else if (v.volts < 13.2) this.set('volt', 'warn', 'electrical', 'Charging low', v.volts.toFixed(1) + ' V running (want 13.5-14.7).');
        else this.clear('volt');
      } else if (!running) {
        if (v.volts < 12.2) this.set('volt', 'warn', 'electrical', 'Battery low', v.volts.toFixed(1) + ' V engine off. Charge or load-test it.');
        else this.clear('volt');
      }
    }

    // Fuel trims (60 s average, warm closed loop)
    if (closed && warm) {
      var st = avg(this.recent('stft', 60000)), lt = v.ltft;
      if (st != null && lt != null) {
        var tot = st + lt;
        var idling = (v.speed || 0) < 3;
        if (tot > 10) this.set('trim', tot > 20 ? 'bad' : 'warn', 'engine', 'Running lean (+' + tot.toFixed(0) + '% trim)',
          idling ? 'Lean at idle points to a vacuum leak, cracked PCV hose or exhaust manifold crack ahead of the O2 sensor.'
            : 'Lean under load points to fuel delivery: filter/regulator, pump or injectors.');
        else if (tot < -10) this.set('trim', tot < -20 ? 'bad' : 'warn', 'engine', 'Running rich (' + tot.toFixed(0) + '% trim)', 'Leaking injector, high fuel pressure or a lazy O2 sensor.');
        else this.clear('trim');
      }
    }

    // Upstream O2 activity
    if (closed && warm && (v.rpm || 0) > 1200) {
      var o = this.recent('o2s1', 20000);
      if (o.length > 15) {
        var cross = 0;
        for (var i = 1; i < o.length; i++) if ((o[i - 1] - 0.45) * (o[i] - 0.45) < 0) cross++;
        if (cross === 0) this.set('o2', 'warn', 'exhaust', 'Upstream O2 sensor not switching', 'Stuck at ' + o[o.length - 1].toFixed(2) + ' V for 20 s in closed loop. Sensor is lazy or dead.');
        else this.clear('o2');
      }
    }

    // Downstream O2 mirroring upstream = cat worn
    var d2 = this.recent('o2s2', 60000);
    if (closed && warm && d2.length > 30) {
      var m = avg(d2), sd = Math.sqrt(avg(d2.map(function (x) { return (x - m) * (x - m); })));
      if (sd > 0.2) this.set('cat', 'warn', 'exhaust', 'Catalytic converter may be weak', 'Downstream O2 is swinging like the upstream one (σ ' + sd.toFixed(2) + ' V).');
      else this.clear('cat');
    }

    // Warm idle
    if (warm && (v.speed || 0) < 1 && (v.throttle || 0) < 15 && running) {
      var rp = this.recent('rpm', 30000);
      if (rp.length > 20 && Math.min.apply(null, rp) > 950) this.set('idle', 'warn', 'engine', 'High warm idle', Math.round(avg(rp)) + ' rpm (normal 650-800). Vacuum leak or dirty idle air control.');
      else if (rp.length > 20) this.clear('idle');
      var mp = this.recent('map', 30000);
      if (mp.length > 5 && Math.min.apply(null, mp) > 45) this.set('vac', 'warn', 'engine', 'Low vacuum at idle', Math.round(avg(mp)) + ' kPa MAP (normal ~30-40). Vacuum leak, valve or timing issue.');
      else if (mp.length > 5) this.clear('vac');
    }

    return Object.keys(this.issues).map(function (k) { return this.issues[k]; }, this);
  }
}

/* ---- Component life ------------------------------------------------------ */
var MONTH = { month: 'short', year: 'numeric' };

export function componentStatus(c) {
  var r = Object.assign({}, c), yrs = c.life[0];
  r.lifeText = yrs ? 'est. life ' + (yrs < 1 ? Math.round(yrs * 12) + ' mo' : yrs + ' yr') + (c.life[1] ? ' / ' + c.life[1].toLocaleString() + ' mi' : '') : '';
  if (!c.inst) {
    r.installed = 'Original or unknown';
    r.level = yrs ? 'info' : 'warn';
    r.suggest = yrs ? 'Inspect - install date unknown' : c.brand;
    return r;
  }
  var d = new Date(c.inst + '-15T12:00:00');
  r.installed = 'Installed ' + d.toLocaleDateString(undefined, MONTH);
  if (!yrs) { r.level = 'ok'; r.suggest = ''; return r; }
  var due = new Date(d); due.setMonth(due.getMonth() + Math.round(yrs * 12));
  var left = (due - Date.now()) / (yrs * 365.25 * DAY);
  r.used = Math.max(0, Math.min(1, 1 - left));
  r.level = left < 0 ? 'bad' : left < 0.15 ? 'warn' : 'ok';
  r.suggest = (left < 0 ? 'Past est. life since ' : 'Replace ~') + due.toLocaleDateString(undefined, MONTH);
  return r;
}

/* Share of tracked, non-consumable components that are no longer stock. */
export function replacedShare(list) {
  var t = list.filter(function (c) { return !c.consumable && c.life[0]; });
  var n = t.filter(function (c) { return c.inst; }).length;
  return { n: n, total: t.length, pct: Math.round(100 * n / t.length) };
}

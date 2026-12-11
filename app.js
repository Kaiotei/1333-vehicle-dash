/* Vehicle Dash - app wiring: vehicle state, OBD link, HUD, 3D picking, side bay, logbook, catalog. */

import { OBD, DemoOBD } from './obd.js?v=1';
import { createScene, PARTS3D } from './scene.js?v=1';
import { LiveMonitor, maintenance, dtcIssues, describeDTC, componentStatus, replacedShare, RANK } from './health.js?v=1';
import { startWeather } from './weather.js?v=1';
import { createHistory } from './history.js?v=1';
import { initGauges, updateGauges, spark, renderMini, renderCard, drawLeader, placeCard, lifeMeter, sheetState, lineChart, esc, icon } from './hud.js?v=1';
import { VEHICLE, ZONES, SCHEDULE, PARTS, COMPONENTS, SEED_LOG, KNOWN } from './vehicle-data.js?v=1';

var $ = function (id) { return document.getElementById(id); };
function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
var MONTH = { month: 'short', year: 'numeric' };

/* ---- State ---------------------------------------------------------------- */
var S = {
  odo: load('vdash_odo', VEHICLE.odo),
  log: load('vdash_log', null),
  set: Object.assign({ tire0: '', tire: '', flip: false, env: 'auto', camp: false }, load('vdash_settings', {})),
  dtc: load('vdash_dtc', null),
  trip: 0, zone: null, alerts: []
};
if (!S.log) { S.log = SEED_LOG.map(function (e, i) { return Object.assign({ id: 's' + i }, e); }); save('vdash_log', S.log); }
var urlEnv = (location.search.match(/[?&]env=(\w+)/) || [])[1];

function tireDia(s) {
  s = (s || '').trim();
  var m = s.match(/^(\d{3})\s*\/\s*(\d{2})\s*R?\s*(\d{2})/i);
  if (m) return +m[3] + 2 * (+m[1] * +m[2] / 100) / 25.4;
  var n = parseFloat(s);
  return n > 20 && n < 45 ? n : null;
}
function tireFactor() { var a = tireDia(S.set.tire0), b = tireDia(S.set.tire); return a && b ? b / a : 1; }
function tireWidth(s) { var m = (s || '').trim().match(/^(\d{3})\s*\//); return m ? +m[1] : null; }
function applyTires() { var a = tireWidth(S.set.tire0), b = tireWidth(S.set.tire); view.setTires(tireFactor(), a && b ? b / a : 1); }

/* ---- OBD ------------------------------------------------------------------ */
var demo = /[?&]demo=1/.test(location.search);
var obd = demo ? new DemoOBD() : new OBD();
var mon = new LiveMonitor();
var hist = createHistory();
var live = {}, lastData = 0, lastSpeedT = 0;

obd.addEventListener('status', function (e) {
  var st = e.detail.state;
  $('conn').dataset.state = st;
  $('conn-txt').textContent = st === 'live' ? (demo ? 'Demo feed' : 'Live') + (obd.protocol ? ' · P' + obd.protocol : '')
    : st === 'idle' ? 'Connect OBD' : e.detail.msg;
  if (st !== 'live') lastSpeedT = 0;
});
obd.addEventListener('data', function (e) {
  var k = e.detail.key, v = e.detail.value, now = Date.now();
  if (k === 'speed') {
    v = v * tireFactor();
    if (lastSpeedT && now - lastSpeedT < 10000) {
      var mi = v * (now - lastSpeedT) / 3600000;
      S.trip += mi;
      if (S.odo != null) S.odo += mi;
    }
    lastSpeedT = now;
  }
  live[k] = v; lastData = now;
  mon.push(k, v);
});
obd.addEventListener('log', function (e) {
  var p = $('adlog');
  p.textContent = (p.textContent + '\n' + e.detail.line).split('\n').slice(-40).join('\n');
});
obd.addEventListener('dtc', function (e) {
  S.dtc = Object.assign({ at: Date.now(), odo: S.odo }, e.detail);
  save('vdash_dtc', S.dtc);
  hist.noteCodes(e.detail.codes.concat(e.detail.pending));
  if (curTab === 'codes') renderCodes();
  refresh();
});
$('conn').addEventListener('click', function () {
  if (!obd.constructor.available()) { flashTape('warn', 'Bluetooth OBD needs Chrome 138+ on Android'); return; }
  if (obd.state === 'live') return openBay('codes');
  obd.pick().catch(function (err) { if (err && err.name !== 'NotFoundError') flashTape('warn', err.message); });
});
if (obd.constructor.available()) obd.autoConnect().catch(function () {});

/* ---- Gauges and modules ---------------------------------------------------- */
initGauges();
var LEVEL = {
  coolant: function (v) { return v > 235 ? 'bad' : v > 222 ? 'warn' : v < 160 ? 'info' : 'ok'; },
  volts: function (v) { return live.rpm > 400 ? (v < 12.6 || v > 15 ? 'bad' : v < 13.2 ? 'warn' : 'ok') : v < 12.2 ? 'warn' : 'ok'; },
  trim: function (v) { return Math.abs(v) > 20 ? 'bad' : Math.abs(v) > 10 ? 'warn' : 'ok'; }
};
var DP = { coolant: 0, volts: 1, trim: 1, map: 0, timing: 0, iat: 0, o2s1: 2 };
function paintFast() {
  document.body.classList.toggle('stale', Date.now() - lastData > 5000);
  if (live.stft != null || live.ltft != null) live.trim = (live.stft || 0) + (live.ltft || 0);
  updateGauges(live);
  document.querySelectorAll('.mod').forEach(function (m) {
    var k = m.dataset.k, v = live[k];
    if (v == null) return;
    if (k === 'fuelsys') { m.querySelector('b').textContent = v; m.dataset.level = /fault/.test(v) ? 'warn' : /Open/.test(v) ? 'info' : 'ok'; return; }
    m.querySelector('b').textContent = (k === 'trim' && v > 0 ? '+' : '') + v.toFixed(DP[k]);
    var lv = LEVEL[k] ? LEVEL[k](v) : 'ok';
    if (lv !== m.dataset.level && (lv === 'warn' || lv === 'bad')) { m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash'); }
    m.dataset.level = lv;
  });
  if (S.odo != null) $('odo').textContent = Math.floor(S.odo).toLocaleString();
  $('trip').textContent = S.trip.toFixed(1);
  view && view.setLive(live);
}
function paintSparks() {
  document.querySelectorAll('.mod canvas').forEach(function (cv) {
    var m = cv.parentNode, k = m.dataset.k;
    var vals = k === 'trim' ? mon.recent('stft', 60000).map(function (s) { return s + (live.ltft || 0); }) : mon.recent(k, 60000);
    spark(cv, k, vals, m.dataset.level);
  });
}
setInterval(paintFast, 200);
setInterval(paintSparks, 1000);
setInterval(function () { if (S.odo != null) save('vdash_odo', S.odo); }, 15000);
setInterval(function () { hist.tick(live, Date.now() - lastData < 5000); }, 1000);

/* ---- 3D --------------------------------------------------------------------- */
var P3 = {}; PARTS3D.forEach(function (p) { P3[p.id] = p; });
var CMAP = {}; COMPONENTS.forEach(function (c) { CMAP[c.id] = c; });
var sel = null;
var view = createScene({
  host: $('world'), labels: $('labels'), reticles: $('reticles'),
  onZone: function (z) { var keys = zoneKeys(z); if (keys.length) showKey(keys[0], keys); },
  onPick: function (hit) {
    if (!hit) return closeCard();
    if (hit.kind === 'spot') { var near = nearComps(hit.n); return showKey({ kind: 'comp', id: near[0].id }, near.map(function (c) { return { kind: 'comp', id: c.id }; })); }
    showKey(hit);
  },
  onReady: function () {
    var hold = Math.max(0, 3200 - performance.now());   // long enough to read the boot quote
    setTimeout(function () {
      document.body.classList.add('ready');
      setTimeout(function () { document.body.classList.remove('boot'); document.body.classList.add('booting'); }, 250);
      setTimeout(function () { document.body.classList.remove('booting'); }, 1600);
    }, hold);
    var um = (location.search.match(/[?&]mode=(xray|cut)/) || [])[1];
    if (um) { while (view.mode !== um) $('btn-scan').click(); }
    var ut = (location.search.match(/[?&]tab=(\w+)/) || [])[1];
    if (ut && TITLES[ut]) openBay(ut);
    var us = (location.search.match(/[?&]sel=(\w+)/) || [])[1];
    if (us && CMAP[us]) setTimeout(function () { showKey({ kind: 'comp', id: us }); }, 300);
    var uf = (location.search.match(/[?&]fig=([\w.-]+)/) || [])[1];
    if (uf) openFig(uf);
    if (/[?&]audit=1/.test(location.search)) setTimeout(audit, 4000);
  },
  onFrame: function () { if (sel) drawLeader(view.screenOf(sel.key)); }
});
view.setFlipped(S.set.flip);
view.setAutoRotate(!!S.set.spin);
applyTires();
if (/[?&]camp=1/.test(location.search)) S.set.camp = true;
view.setCamp(!!S.set.camp);
function applyLabels(on) {
  document.body.classList.toggle('labels-on', on);
  $('btn-labels').setAttribute('aria-pressed', on ? 'true' : 'false');
  $('btn-labels').title = on ? 'Hide part labels' : 'Show all part labels';
  view.setLabels(on);
}
if (/[?&]labels=1/.test(location.search)) S.set.labels = true;
applyLabels(!!S.set.labels);
$('btn-labels').addEventListener('click', function () { S.set.labels = !S.set.labels; save('vdash_settings', S.set); applyLabels(S.set.labels); });
view.env.setOverride(urlEnv || S.set.env);

/* Scan button cycles: normal -> X-ray -> Cut -> normal. */
var MODES = ['normal', 'xray', 'cut'], MODE_LABEL = { normal: 'Scan', xray: 'X-ray', cut: 'Cutaway' };
$('btn-scan').addEventListener('click', function () {
  var m = MODES[(MODES.indexOf(view.mode) + 1) % MODES.length];
  view.setMode(m);
  this.classList.toggle('on', m !== 'normal');
  this.querySelector('span').textContent = MODE_LABEL[m];
  $('cutbar').hidden = m !== 'cut';
});
$('cut').addEventListener('input', function () { view.setCut(+this.value); });

/* ---- Part model for the card ------------------------------------------------- */
function compStatus(id) {
  var c = componentStatus(CMAP[id]);
  c.zoneLabel = ZONES[c.zone].label;
  c.dueText = c.dueDate ? c.dueDate.toLocaleDateString(undefined, MONTH) : (c.suggest || '').replace(/^(Replace ~|Past est\. life since )/, '');
  return c;
}
function model(key) {
  if (key.kind === 'comp') { var c = compStatus(key.id); c.key = key; c.figs = figsFor(key.id); return c; }
  var p = P3[key.id];
  if (p.cid && CMAP[p.cid]) { var m = compStatus(p.cid); m.key = key; m.name = p.name; m.figs = figsFor(p.id).concat(figsFor(p.cid)); return m; }
  return { key: key, id: p.id, name: p.name, zone: p.zone, zoneLabel: ZONES[p.zone].label, level: 'info', inst: null, life: [0, 0], installed: 'Factory',
    lifeText: '', brand: p.spec || '', dueText: 'Inspect', figs: figsFor(p.id) };
}
function relatedLog(m) {
  var words = (m.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 3 && !/front|rear|left|right|with/.test(w); });
  return S.log.filter(function (e) {
    var t = (e.task || '').toLowerCase();
    return (m.inst && e.date && e.date.slice(0, 7) === m.inst && e.zone === m.zone) || words.some(function (w) { return t.indexOf(w) >= 0; });
  }).sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
}
function zoneKeys(zone) {
  var keys = PARTS3D.filter(function (p) { return p.zone === zone; }).map(function (p) { return { kind: 'part', id: p.id }; });
  var covered = {}; PARTS3D.forEach(function (p) { if (p.cid) covered[p.cid] = 1; });
  COMPONENTS.forEach(function (c) { if (c.zone === zone && !covered[c.id]) keys.push({ kind: 'comp', id: c.id }); });
  return keys;
}
var curList = [];
function sameKey(a, b) { return a && b && a.kind === b.kind && a.id === b.id; }
function showKey(key, list) {
  var m = model(key);
  curList = list && list.length > 1 ? list : zoneKeys(m.zone);
  sel = { key: key };
  var pos = curList.findIndex(function (k) { return sameKey(k, key); }) + 1;
  m.id = key.kind + ':' + key.id;
  renderCard(m, pos || 1, curList.length, relatedLog(m), m.figs.length > 0);
  var ci = $('card-set-inst'), cid = key.kind === 'comp' ? key.id : (P3[key.id].cid && CMAP[P3[key.id].cid] ? P3[key.id].cid : null);
  ci.parentNode.hidden = !cid; ci.dataset.cid = cid || ''; ci.value = cid ? (CMAP[cid].inst || '') : '';
  var ld = $('leader'); ld.classList.remove('fresh'); void ld.getBoundingClientRect(); ld.classList.add('fresh');
  view.select(key);
  var p = view.screenOf(key);
  placeCard(p ? p.x : innerWidth / 2);
}
function closeCard() { $('card').hidden = true; sel = null; view.select(null); drawLeader(null); }
$('card-x').addEventListener('click', closeCard);
/* "Replaced on": the install month for a tracked part, saved in this browser (vdash_inst). */
$('card-set-inst').addEventListener('change', function () {
  var cid = this.dataset.cid; if (!cid) return;
  var map = load('vdash_inst', {});
  if (/^\d{4}-\d{2}$/.test(this.value)) map[cid] = this.value; else delete map[cid];
  save('vdash_inst', map); CMAP[cid].inst = map[cid] || null;
  refresh(); if (sel) showKey(sel.key, curList);
});
$('card-also').addEventListener('click', function (ev) {
  var b = ev.target.closest('button');
  if (b && b.dataset.cat) openFigList(model(sel.key));
});
function step(d) {
  if (!sel) return;
  var i = curList.findIndex(function (k) { return sameKey(k, sel.key); });
  showKey(curList[(i + d + curList.length) % curList.length], curList);
}
$('card-prev').addEventListener('click', function () { step(-1); });
$('card-next').addEventListener('click', function () { step(1); });

function nearComps(n) {
  return COMPONENTS.map(function (c) {
    var p = c.pos, x = n[0], z = n[2];
    if (c.sym) x = Math.abs(x) * (p[0] < 0 ? -1 : 1);
    if (c.sym === 'xz') z = Math.abs(z) * (p[2] < 0 ? -1 : 1);
    return { c: c, d: Math.hypot((x - p[0]) * 0.8, (n[1] - p[1]) * 1.2, z - p[2]) };
  }).sort(function (a, b) { return a.d - b.d; })
    .filter(function (r, i) { return i < 3 || r.d < 0.3; }).slice(0, 6)
    .map(function (r) { return r.c; });
}

/* ---- Health aggregation ------------------------------------------------------ */
var issues = [];
function refresh() {
  var maint = maintenance(S.odo, S.log);
  var dtc = dtcIssues(S.dtc);
  var wx = S.alerts.map(function (a) { return { zone: null, level: 'warn', title: a.properties.event, text: a.properties.headline || '', src: 'wx' }; });
  issues = mon.evaluate().concat(dtc, wx, maint.filter(function (m) { return m.level === 'bad' || m.level === 'warn'; })
    .map(function (m) { return { zone: m.zone, level: m.level, title: m.title + (m.level === 'bad' ? ' overdue' : ' due soon'), text: m.due + (m.spec ? ' · ' + m.spec : ''), src: 'maint' }; }));
  issues.sort(function (a, b) { return RANK[b.level] - RANK[a.level]; });

  var comps = COMPONENTS.map(componentStatus);
  var levels = {}, worst = 'ok';
  issues.concat(maint, comps).forEach(function (i) {
    if (!i.zone) return;
    var lv = i.level === 'info' ? 'ok' : i.level;
    if (RANK[lv] > RANK[levels[i.zone] || 'ok']) levels[i.zone] = lv;
  });
  issues.forEach(function (i) { if (RANK[i.level] > RANK[worst]) worst = i.level; });
  view.setLevels(levels);

  var pl = {}, cl = {};
  comps.forEach(function (c) { cl[c.id] = c.level; pl['c:' + c.id] = c.level === 'info' ? 'ok' : c.level; });
  PARTS3D.forEach(function (p) { pl[p.id] = p.cid && cl[p.cid] && cl[p.cid] !== 'info' ? cl[p.cid] : 'ok'; });
  view.setPartLevels(pl);

  var n = issues.filter(function (i) { return i.level === 'bad' || i.level === 'warn'; }).length;
  $('badge').hidden = !n; $('badge').textContent = n;
  var t = $('tape');
  t.dataset.level = worst === 'info' ? 'ok' : worst;
  t.querySelector('span').innerHTML = issues.length
    ? issues.slice(0, 3).map(function (i) { return i.level === 'warn' || i.level === 'bad' ? '<b data-level="' + i.level + '">' + esc(i.title) + '</b>' : '<span>' + esc(i.title) + '</span>'; }).join('')
    : 'All systems nominal';
  var sh = replacedShare(COMPONENTS);
  $('pct').textContent = sh.pct + '%';
  renderMini(comps);
  // live-refresh only the read-only panes; Parts and Service keep their search, scroll and inputs
  if (!$('bay').hidden && (curTab === 'health' || curTab === 'codes')) renderPane(curTab);
}
setInterval(refresh, 2000);
function flashTape(level, msg) { var t = $('tape'); t.dataset.level = level; t.querySelector('span').innerHTML = '<b>' + esc(msg) + '</b>'; }

/* ---- Side bay ----------------------------------------------------------------- */
var curTab = 'health', TITLES = { health: 'Status', service: 'Service', codes: 'Trouble codes', history: 'Logbook', parts: 'Parts & build sheet', settings: 'Settings' };
function openBay(tab) { $('bay').hidden = false; showTab(tab || curTab); }
function moveInd() {
  var on = document.querySelector('#cmd [data-tab].on'), ind = $('cmd-ind');
  if (!on) { ind.style.opacity = 0; return; }
  ind.style.opacity = 1; ind.style.left = on.offsetLeft + 'px'; ind.style.width = on.offsetWidth + 'px';
}
addEventListener('resize', moveInd);
function closeBay() { $('bay').hidden = true; S.zone = null; document.querySelectorAll('#cmd [data-tab]').forEach(function (b) { b.classList.remove('on'); }); moveInd(); }
function showTab(tab) {
  curTab = tab;
  $('bay-title').textContent = TITLES[tab];
  document.querySelectorAll('#cmd [data-tab]').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
  moveInd();
  document.querySelectorAll('.pane').forEach(function (p) { p.hidden = p.dataset.pane !== tab; });
  var chip = $('zone-chip');
  chip.hidden = !S.zone || ['health', 'parts', 'service'].indexOf(tab) < 0;
  if (S.zone) chip.querySelector('em').textContent = ZONES[S.zone].label;
  renderPane(tab);
}
function renderPane(tab) {
  ({ health: renderHealth, service: renderService, codes: renderCodes, parts: renderParts, settings: renderSettings, history: renderHistory })[tab]();
}
document.querySelectorAll('#cmd [data-tab]').forEach(function (b) {
  b.addEventListener('click', function () {
    if (!$('bay').hidden && curTab === b.dataset.tab) return closeBay();
    openBay(b.dataset.tab);
  });
});
$('bay-x').addEventListener('click', closeBay);
$('tape').addEventListener('click', function () { openBay('health'); });
$('zone-chip').querySelector('button').addEventListener('click', function () { S.zone = null; view.home(); showTab(curTab); });
document.querySelector('.wx-alert').addEventListener('click', function () { S.zone = null; openBay('health'); });

function inZone(z) { return !S.zone || z === S.zone; }
function ent(level, title, text, pill) {
  return '<div class="ent" data-level="' + level + '"><i></i><div><div class="eh"><b>' + esc(title) + '</b>' + (pill ? '<span class="pill">' + esc(pill) + '</span>' : '') + '</div>' +
    (text ? '<p>' + esc(text) + '</p>' : '') + '</div></div>';
}

function renderHealth() {
  var list = issues.filter(function (i) { return inZone(i.zone) || (!S.zone && !i.zone); });
  var known = KNOWN.filter(function (k) { return inZone(k.zone); });
  var h = list.length ? list.map(function (i) { return ent(i.level, i.title, i.text, { live: 'Live', dtc: 'Code', maint: 'Service', wx: 'Weather' }[i.src]); }).join('')
    : ent('ok', 'Nothing flagged' + (S.zone ? ' in ' + ZONES[S.zone].label : ''), 'Live sensors, trouble codes, maintenance and weather are all clear.');
  if (known.length) {
    h += '<h3>Watch list, to-dos &amp; upgrades</h3>' + known.map(function (k) {
      return ent(k.kind === 'upgrade' ? 'up' : k.kind === 'todo' ? 'warn' : 'info', k.title, k.text, { upgrade: 'Upgrade', todo: 'To do', watch: 'Watch' }[k.kind]);
    }).join('');
  }
  $('health-list').innerHTML = (S.zone ? '' : goalBlock()) + h;
}
/* Mileage goal from setup (optional): progress on the odometer. */
function goalBlock() {
  var odo = S.odo, G = VEHICLE.goal;
  if (odo == null || !G) return '';
  var left = Math.max(0, G - odo);
  return '<div class="goal"><div class="sheet-head"><b>' + Math.min(100, odo / G * 100).toFixed(1) + '%</b><span>of the way to ' + G.toLocaleString() + ' mi' +
    '<small>' + Math.round(left).toLocaleString() + ' mi to go</small></span></div>' + lifeMeter(20, Math.min(1, odo / G), 'life20') + '</div>';
}

function renderService() {
  var m = maintenance(S.odo, S.log).filter(function (r) { return inZone(r.zone); });
  $('sched').innerHTML = m.map(function (r) {
    return '<div class="ent" data-level="' + r.level + '"><i></i><div><b>' + esc(r.title) + '</b><small>' + esc(r.due) + '</small>' +
      (r.spec ? '<p>' + esc(r.spec) + '</p>' : '') + '</div><button class="ib" data-done="' + r.id + '" aria-label="Mark done today" title="Mark done today">' + icon('check') + '</button></div>';
  }).join('');
  var sel2 = document.querySelector('#log-form select');
  if (!sel2.options.length) {
    sel2.innerHTML = '<option value="">Counts toward…</option>' + SCHEDULE.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('');
    document.querySelector('#log-form [name=date]').value = today();
  }
  var log = S.log.filter(function (e) { return inZone(e.zone); }).slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
  $('log').innerHTML = log.map(function (e) {
    return '<div class="ent lrow" data-level="info"><i></i><div><b>' + esc(e.task) + '</b><small>' + esc(e.date || 'date unknown') + ' · ' + (e.miles != null ? Math.round(e.miles).toLocaleString() + ' mi' : 'miles unknown') + (e.note ? ' · ' + esc(e.note) : '') + '</small></div>' +
      '<span class="acts"><button class="ib" data-miles="' + e.id + '" aria-label="Set miles" title="Set miles">' + icon('edit') + '</button><button class="ib" data-del="' + e.id + '" aria-label="Delete entry" title="Delete entry">' + icon('trash') + '</button></span></div>';
  }).join('');
}
$('sched').addEventListener('click', function (ev) {
  var bt = ev.target.closest('button'), id = bt && bt.dataset.done; if (!id) return;
  var s = SCHEDULE.find(function (x) { return x.id === id; });
  S.log.push({ id: 'l' + Date.now(), date: today(), miles: S.odo != null ? Math.round(S.odo) : null, task: s.name, zone: s.zone, covers: [id] });
  save('vdash_log', S.log); refresh(); renderService();
});
$('log').addEventListener('click', function (ev) {
  var bt = ev.target.closest('button'); if (!bt) return;
  var del = bt.dataset.del, mid = bt.dataset.miles;
  if (del) {
    if (bt.classList.contains('armed')) { S.log = S.log.filter(function (e) { return e.id !== del; }); save('vdash_log', S.log); renderService(); refresh(); }
    else { bt.classList.add('armed'); bt.title = 'Tap again to delete'; bt.setAttribute('aria-label', 'Tap again to delete'); setTimeout(function () { bt.classList.remove('armed'); bt.title = 'Delete entry'; }, 4000); }
  }
  if (mid) {
    var row = bt.closest('.lrow');
    if (row.querySelector('input')) return;
    var inp = document.createElement('input');
    inp.type = 'number'; inp.inputMode = 'numeric'; inp.placeholder = 'Miles at service';
    inp.addEventListener('change', function () {
      var e = S.log.find(function (x) { return x.id === mid; });
      e.miles = inp.value === '' ? null : +inp.value;
      save('vdash_log', S.log); renderService(); refresh();
    });
    row.children[1].appendChild(inp); inp.focus();
  }
});
$('log-form').addEventListener('submit', function (ev) {
  ev.preventDefault();
  var f = ev.target, cov = f.covers.value, s = SCHEDULE.find(function (x) { return x.id === cov; });
  S.log.push({ id: 'l' + Date.now(), date: f.date.value, miles: f.miles.value === '' ? null : +f.miles.value,
    task: f.task.value, zone: s ? s.zone : (S.zone || 'engine'), covers: cov ? [cov] : [] });
  save('vdash_log', S.log);
  f.task.value = ''; f.miles.value = '';
  renderService(); refresh();
});

function renderCodes() {
  var d = S.dtc;
  $('dtc-meta').textContent = d ? 'Last read ' + new Date(d.at).toLocaleString() + (d.mil != null ? ' · Check-engine light ' + (d.mil ? 'ON' : 'off') : '') : 'Not read yet. Key on or engine running, then read codes.';
  if (!d) { $('dtc-list').innerHTML = ''; return; }
  var h = d.codes.map(function (c) { return ent('bad', c, describeDTC(c)); }).join('') +
    d.pending.filter(function (c) { return d.codes.indexOf(c) < 0; }).map(function (c) { return ent('warn', c + ' · pending', describeDTC(c)); }).join('');
  if (!h) h = ent('ok', 'No trouble codes', '');
  if (d.freeze) {
    var ff = d.freeze, names = { coolant: ['Coolant', '°F', 0], rpm: ['RPM', '', 0], speed: ['Speed', 'mph', 0], load: ['Load', '%', 0], stft: ['Short trim', '%', 1], ltft: ['Long trim', '%', 1], map: ['Manifold', 'kPa', 0] };
    h += '<h3>Freeze frame</h3><div class="ff">' + Object.keys(ff).map(function (k) {
      return '<span>' + names[k][0] + '<b>' + ff[k].toFixed(names[k][2]) + names[k][1] + '</b></span>';
    }).join('') + '</div>';
  }
  $('dtc-list').innerHTML = h;
}
$('dtc-read').addEventListener('click', function () {
  var b = this; b.disabled = true; b.textContent = 'Reading…';
  obd.readDTC().catch(function (e) { $('dtc-meta').textContent = e.message; })
    .finally(function () { b.disabled = false; b.textContent = 'Read codes'; });
});
$('dtc-clear').addEventListener('click', function () {
  var b = this;
  if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again to clear'; setTimeout(function () { delete b.dataset.armed; b.textContent = 'Clear codes'; }, 4000); return; }
  delete b.dataset.armed; b.disabled = true; b.textContent = 'Clearing…';
  obd.clearDTC().then(function (ok) {
    $('dtc-meta').textContent = ok ? 'Codes cleared. Readiness monitors reset - drive a few days before an inspection.' : 'Clear failed. Engine must be off, key on.';
    if (ok) return obd.readDTC();
  }).catch(function (e) { $('dtc-meta').textContent = e.message; })
    .finally(function () { b.disabled = false; b.textContent = 'Clear codes'; });
});

/* ---- Parts: build sheet, component life, catalog browser ---------------------- */
function renderParts() {
  var all = COMPONENTS.map(function (c) { return compStatus(c.id); }), sh = replacedShare(COMPONENTS);
  var order = Object.keys(ZONES);
  var sorted = all.slice().sort(function (a, b) { return order.indexOf(a.zone) - order.indexOf(b.zone); });
  var h = '<div class="sheet-head"><b>' + sh.pct + '%</b><span>of ' + esc(VEHICLE.nick) + ' is no longer stock<small>' + sh.n + ' of ' + sh.total + ' tracked parts replaced · filters and fluids not counted</small></span></div>' +
    '<div class="sheet">' + sorted.map(function (c) { return '<i data-st="' + sheetState(c) + '" data-id="' + c.id + '" title="' + esc(c.name) + '" tabindex="0"></i>'; }).join('') + '</div>' +
    '<div class="legend"><span><i style="background:var(--go)"></i>Replaced, healthy</span><span><i style="background:var(--steel)"></i>Original / unknown</span><span><i style="background:var(--amber)"></i>Due soon</span><span><i style="background:var(--red)"></i>Past est. life</span><span><i style="background:var(--olive)"></i>Filters &amp; fluids</span></div>' +
    '<h3>Vehicle</h3>' + (VEHICLE.name ? '' : '<p class="muted">Add your VIN in Settings, Vehicle setup, to fill this in.</p>') + '<dl class="spec">' + [
      ['Vehicle', VEHICLE.name], ['Body', VEHICLE.body], ['Engine', VEHICLE.engine], ['Transmission', VEHICLE.trans], ['Drive', VEHICLE.drive],
      ['Fuel', VEHICLE.fuel], ['Weight class', VEHICLE.gvwr], ['Built', VEHICLE.plant], ['Tires', S.set.tire || '']
    ].filter(function (r) { return r[1]; }).map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>';
  Object.keys(ZONES).filter(inZone).forEach(function (z) {
    var cs = all.filter(function (c) { return c.zone === z; });
    if (!cs.length) return;
    h += '<h3>' + esc(ZONES[z].label) + '</h3>' + cs.map(function (c) {
      return '<div class="ent" data-level="' + c.level + '"><i></i><div><b>' + esc(c.name) + '</b><small>' + esc(c.installed) + (c.brand && c.inst ? ' · ' + esc(c.brand) : '') + '</small>' +
        (c.suggest ? '<small>' + esc(c.suggest) + (c.lifeText ? ' · ' + esc(c.lifeText) : '') + '</small>' : '') +
        (c.used != null ? lifeMeter(10, c.used, 'life10') : '') + '</div><button class="ib" data-show="' + c.id + '" aria-label="Show on the model" title="Show on the model">' + icon('target') + '</button></div>';
    }).join('');
  });
  $('parts').innerHTML = h;
}
$('parts').addEventListener('click', function (ev) {
  var t = ev.target.closest('[data-show],[data-id],[data-fig]');
  if (!t) return;
  if (t.dataset.fig) return openFig(t.dataset.fig, t.dataset.pn);
  var id = t.dataset.show || t.dataset.id;
  closeBay();
  showKey({ kind: 'comp', id: id });
});

/* No parts catalog ships with the blank template; the drawing viewer stays idle. */
var CAT = null, catP = null;
function catalog() { return catP || (catP = Promise.resolve(null)); }
function figsFor(id) { return (CAT && CAT.links && CAT.links[id]) || []; }
catalog();

function fitLabel(F) {
  var y = 0, m = 0;
  F.items.forEach(function (i) { if (i.fit === 'yes') y++; else if (i.fit === 'maybe') m++; });
  return y + ' fit' + (m ? ' · ' + m + ' check' : '');
}
function catBrowse(q) {
  var box = $('cat-res'); if (!box) return;
  catalog().then(function (d) {
    if (!d) { box.innerHTML = '<p class="muted">Catalog not available.</p>'; return; }
    q = (q || '').trim().toLowerCase();
    if (!q) {
      box.innerHTML = d.groups.map(function (g) {
        return '<h3>' + esc(g.code + ' · ' + g.title) + '</h3>' + g.figs.map(function (f) {
          var F = d.figs[f];
          return '<button class="figrow" data-fig="' + f + '"><em>' + f + '</em><b>' + esc(F.title) + '</b><small>' + fitLabel(F) + '</small></button>';
        }).join('');
      }).join('');
      return;
    }
    var qn = q.replace(/\s+/g, ''), hits = [];
    Object.keys(d.figs).forEach(function (f) {
      d.figs[f].items.forEach(function (it) {
        if (it.fit === 'no') return;
        if ((it.pn || '').toLowerCase().indexOf(qn) >= 0 || (it.desc || '').toLowerCase().indexOf(q) >= 0) hits.push({ f: f, it: it });
      });
    });
    box.innerHTML = hits.slice(0, 80).map(function (x) {
      return '<button class="hit" data-fig="' + x.f + '" data-pn="' + esc(x.it.pn) + '"><b>' + esc(x.it.desc) + '</b><code>' + esc(x.it.pn || '-') + '</code><small>Fig ' + x.f + ' · ' + esc(d.figs[x.f].title) + ' · item ' + esc(x.it.item) + ' · ' + x.it.fit + '</small></button>';
    }).join('') || '<p class="muted">No matching parts.</p>';
  });
}

function openFigList(m) {
  catalog().then(function (d) {
    if (!d) return;
    var figs = m.figs.filter(function (f) { return d.figs[f]; });
    if (figs.length === 1) return openFig(figs[0]);
    openBay('parts');
    setTimeout(function () {
      var res = $('cat-res'); if (!res) return;
      res.innerHTML = '<h3>' + esc(m.name) + '</h3>' + figs.map(function (f) { return '<button class="figrow" data-fig="' + f + '"><em>' + f + '</em><b>' + esc(d.figs[f].title) + '</b><small>' + fitLabel(d.figs[f]) + '</small></button>'; }).join('');
      res.scrollIntoView();
    }, 30);
  });
}

function openFig(f, pn) {
  catalog().then(function (d) {
    var F = d && d.figs[f]; if (!F) return;
    $('dwg-fig').textContent = 'Fig ' + f;
    $('dwg-title').textContent = F.title;
    var wrap = $('dwg-img'), img = wrap.querySelector('img');
    wrap.querySelectorAll('.co').forEach(function (c) { c.remove(); });
    img.src = F.img ? 'fig/' + F.img : '';
    var bx = F.box || [0, 0, 1000, 1000];
    (F.callouts || []).forEach(function (c) {
      var b = document.createElement('button');
      b.className = 'co'; b.dataset.item = c.item; b.title = 'Item ' + c.item;
      b.style.left = ((c.x - bx[0]) / (bx[2] - bx[0]) * 100) + '%';
      b.style.top = ((c.y - bx[1]) / (bx[3] - bx[1]) * 100) + '%';
      wrap.appendChild(b);
    });
    var rank = { yes: 0, maybe: 1, no: 2 };
    var rows = F.items.slice().sort(function (a, b) { return rank[a.fit] - rank[b.fit] || (parseInt(a.item, 10) || 0) - (parseInt(b.item, 10) || 0); });
    $('dwg-tab').innerHTML = rows.map(function (it) {
      return '<button class="crow2' + (it.fit === 'no' ? ' no' : '') + (pn && it.pn === pn ? ' on' : '') + '" data-item="' + esc(it.item) + '"><span class="n">' + esc(it.item) + '</span><b>' + esc(it.desc) + '</b><code>' + esc(it.pn || 'not serviced') + '</code>' +
        '<small>Qty ' + esc(it.qty || '-') + ' · <span class="fits ' + it.fit + '">' + (it.fit === 'yes' ? 'Fits' : it.fit === 'maybe' ? 'Check option' : 'Other build') + '</span>' + (it.why ? ' · ' + esc(it.why) : '') + '</small></button>';
    }).join('');
    $('dwg').hidden = false;
    if (pn) { var on = $('dwg-tab').querySelector('.on'); on && on.scrollIntoView({ block: 'center' }); hiItem(on && on.dataset.item); }
  });
}
function hiItem(item) {
  document.querySelectorAll('#dwg .co').forEach(function (c) { c.classList.toggle('on', c.dataset.item === item); });
  document.querySelectorAll('#dwg .crow2').forEach(function (r) { r.classList.toggle('on', r.dataset.item === item); });
}
$('dwg-img').addEventListener('click', function (ev) {
  var c = ev.target.closest('.co'); if (!c) return;
  hiItem(c.dataset.item);
  var r = $('dwg-tab').querySelector('.crow2.on'); r && r.scrollIntoView({ block: 'center', behavior: 'smooth' });
});
$('dwg-tab').addEventListener('click', function (ev) { var r = ev.target.closest('.crow2'); if (r) hiItem(r.dataset.item); });
$('dwg-x').addEventListener('click', function () { $('dwg').hidden = true; });

/* ---- Logbook ------------------------------------------------------------------ */
function renderHistory() {
  var box = $('hist');
  box.innerHTML = '<p class="muted">Loading logbook…</p>';
  hist.trips().then(function (trips) {
    var now = Date.now(), DAY = 864e5;
    var miles = trips.reduce(function (s, t) { return s + t.miles; }, 0);
    var secs = trips.reduce(function (s, t) { return s + t.secs; }, 0);
    var m30 = trips.filter(function (t) { return now - t.start < 30 * DAY; }).reduce(function (s, t) { return s + t.miles; }, 0);
    var h = '<div class="kv"><span><em>Logged</em><b>' + miles.toFixed(0) + ' mi</b></span><span><em>Trips</em><b>' + trips.length + '</b></span>' +
      '<span><em>Engine hours</em><b>' + (secs / 3600).toFixed(1) + '</b></span><span><em>Last 30 days</em><b>' + m30.toFixed(0) + ' mi</b></span></div>' +
      '<p class="muted">Each time the engine runs while linked, the dash records a trip with second-by-second readings on this device. Trends below build up over weeks.</p>' +
      '<h3>Miles per day · 30 days</h3><canvas class="chart" id="ch-days"></canvas>' +
      '<h3>Fuel trim per trip</h3><canvas class="chart" id="ch-trim"></canvas><p class="muted">Creeping above +10% across trips points to a developing vacuum or exhaust leak.</p>' +
      '<h3>Peak coolant per trip</h3><canvas class="chart" id="ch-cool"></canvas>' +
      '<h3>Resting battery before start</h3><canvas class="chart" id="ch-batt"></canvas><p class="muted">A slide under 12.4 V over weeks means the battery is aging.</p>' +
      '<h3>Trips</h3>' + (trips.slice(0, 40).map(function (t) {
        var d = new Date(t.start);
        return '<button class="trip" data-trip="' + t.id + '"><b>' + d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + '</b><code>' + t.miles.toFixed(1) + ' mi</code>' +
          '<small>' + Math.round(t.secs / 60) + ' min · top ' + Math.round(t.maxSpeed) + ' mph · idle ' + Math.round(t.idle / 60) + ' min' + (t.coolMax ? ' · coolant max ' + Math.round(t.coolMax) + '°' : '') + (t.codes.length ? ' · codes ' + t.codes.join(' ') : '') + '</small></button>';
      }).join('') || '<p class="muted">No trips yet. Connect your OBD adapter and drive.</p>') +
      '<div id="trip-detail"></div><h3>' + esc(VEHICLE.nick) + ' timeline</h3>' + timeline();
    box.innerHTML = h;
    var days = {};
    trips.forEach(function (t) { var k = Math.floor((t.start - now) / DAY); if (k > -30) days[k] = (days[k] || 0) + t.miles; });
    lineChart($('ch-days'), [{ c: '#c9b48a', bars: true, pts: Object.keys(days).map(function (k) { return [+k, days[k]]; }) }], { min: 0, empty: 'No trips logged yet' });
    var asc = trips.slice().reverse();
    lineChart($('ch-trim'), [{ c: '#e3d3b1', dots: true, pts: asc.filter(function (t) { return t.trimN > 30; }).map(function (t) { return [t.start, t.trimSum / t.trimN]; }) }],
      { min: -20, max: 20, dp: 0, bands: [{ lo: 10, hi: 20, c: 'rgba(255,176,0,.12)' }, { lo: -20, hi: -10, c: 'rgba(255,176,0,.12)' }], empty: 'Needs a few warm trips' });
    lineChart($('ch-cool'), [{ c: '#a7c06a', dots: true, pts: asc.filter(function (t) { return t.coolMax; }).map(function (t) { return [t.start, t.coolMax]; }) }],
      { min: 150, max: 250, bands: [{ lo: 222, hi: 250, c: 'rgba(255,74,50,.12)' }], empty: 'No coolant data yet' });
    lineChart($('ch-batt'), [{ c: '#ffb000', dots: true, pts: asc.filter(function (t) { return t.restV; }).map(function (t) { return [t.start, t.restV]; }) }],
      { min: 11.5, max: 13, dp: 1, bands: [{ lo: 11.5, hi: 12.4, c: 'rgba(255,74,50,.12)' }], empty: 'No battery readings yet' });
  });
}
function timeline() {
  var ev = S.log.filter(function (e) { return e.date; }).slice().sort(function (a, b) { return b.date.localeCompare(a.date); });
  var yr = '', h = '<div class="tl">';
  ev.forEach(function (e) {
    var y = e.date.slice(0, 4);
    if (y !== yr) { yr = y; h += '<div class="yr">' + y + '</div>'; }
    h += '<div class="ev" data-level="' + (/inspection/i.test(e.task) ? 'ok' : 'info') + '"><small>' + new Date(e.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short' }) + '</small>' + esc(e.task) + '</div>';
  });
  return h + (VEHICLE.year ? '<div class="yr">' + esc(VEHICLE.year) + '</div><div class="ev"><small>Built</small>' + esc(VEHICLE.plant || VEHICLE.name) + '</div>' : '') + '</div>';
}
$('hist').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-trip]'); if (!b) return;
  var id = +b.dataset.trip;
  hist.samples(id).then(function (s) {
    var box = $('trip-detail');
    box.innerHTML = '<h3>Trip ' + new Date(id).toLocaleString() + '</h3><canvas class="chart tall" id="ch-trip"></canvas><p class="muted">Speed (sand), rpm ÷ 50 (champagne), coolant °F (green).</p>';
    lineChart($('ch-trip'), [
      { c: '#c9b48a', pts: s.filter(function (x) { return x.speed != null; }).map(function (x) { return [x.t, x.speed]; }) },
      { c: '#e3d3b1', pts: s.filter(function (x) { return x.rpm != null; }).map(function (x) { return [x.t, x.rpm / 50]; }) },
      { c: '#a7c06a', pts: s.filter(function (x) { return x.coolant != null; }).map(function (x) { return [x.t, x.coolant]; }) }
    ], { min: 0, empty: 'No samples' });
    box.scrollIntoView({ behavior: 'smooth' });
  });
});

/* ---- Settings ------------------------------------------------------------------ */
function renderSettings() {
  if (document.activeElement && document.activeElement.closest('[data-pane=settings]')) return;
  $('set-odo').value = S.odo != null ? Math.round(S.odo) : '';
  $('set-tire0').value = S.set.tire0 || '';
  $('set-tire').value = S.set.tire || '';
  $('set-flip').checked = !!S.set.flip;
  $('set-spin').checked = !!S.set.spin;
  $('set-camp').checked = !!S.set.camp;
  $('set-env').value = S.set.env || 'auto';
  $('set-q').value = view.quality.mode;
  var f = tireFactor();
  $('tire-note').textContent = f !== 1 ? 'Speed and miles corrected by ' + ((f - 1) * 100).toFixed(1) + '%.' : 'No tire correction.';
}
$('set-odo').addEventListener('change', function () { S.odo = this.value === '' ? null : +this.value; save('vdash_odo', S.odo); refresh(); });
$('set-tire0').addEventListener('change', function () { S.set.tire0 = this.value; save('vdash_settings', S.set); this.blur(); applyTires(); renderSettings(); });
$('set-tire').addEventListener('change', function () { S.set.tire = this.value; save('vdash_settings', S.set); this.blur(); applyTires(); renderSettings(); });
$('set-camp').addEventListener('change', function () { S.set.camp = this.checked; save('vdash_settings', S.set); view.setCamp(S.set.camp); });
$('set-flip').addEventListener('change', function () { S.set.flip = this.checked; save('vdash_settings', S.set); view.setFlipped(S.set.flip); });
$('set-spin').addEventListener('change', function () { S.set.spin = this.checked; save('vdash_settings', S.set); view.setAutoRotate(S.set.spin); });
$('set-env').addEventListener('change', function () { S.set.env = this.value; save('vdash_settings', S.set); view.env.setOverride(this.value); });
$('set-q').addEventListener('change', function () { view.quality.set(this.value); });
$('exp').addEventListener('click', function () {
  hist.exportAll().then(function (h) {
    var data = JSON.stringify({ odo: S.odo, log: S.log, set: S.set, trips: h.trips });
    var ta = $('backup'); ta.hidden = false; ta.value = data; ta.select();
    (navigator.clipboard ? navigator.clipboard.writeText(data) : Promise.reject()).then(function () { $('exp').textContent = 'Copied'; }, function () { $('exp').textContent = 'Select & copy'; });
  });
});
$('imp').addEventListener('click', function () {
  var ta = $('backup');
  if (ta.hidden || !ta.value) { ta.hidden = false; ta.value = ''; ta.focus(); return; }
  try {
    var d = JSON.parse(ta.value);
    if (d.odo !== undefined) { S.odo = d.odo; save('vdash_odo', S.odo); }
    if (Array.isArray(d.log)) { S.log = d.log; save('vdash_log', S.log); }
    if (d.set) { S.set = Object.assign(S.set, d.set); save('vdash_settings', S.set); }
    ta.value = ''; ta.hidden = true; $('imp').textContent = 'Restored';
    refresh(); renderSettings();
  } catch (e) { $('imp').textContent = 'Invalid backup'; }
});

/* ---- Layout self-check (?audit=1): logs clipped or off-screen elements -------------- */
function audit() {
  var out = [];
  function name(el) { return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '') + ' [' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28) + ']'; }
  ['hud', 'card', 'bay', 'dwg'].forEach(function (id) {
    var root = $(id); if (!root || root.hidden) return;
    [root].concat([].slice.call(root.querySelectorAll('*'))).forEach(function (el) {
      if (el.closest('svg') || el.tagName === 'CANVAS' || el.tagName === 'IMG') return;
      var r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
      var cs = getComputedStyle(el); if (cs.visibility === 'hidden') return;
      if (r.right > innerWidth + 1 || r.left < -1) { out.push('offscreen ' + name(el)); return; }
      var ell = cs.textOverflow === 'ellipsis', scroll = /auto|scroll/.test(cs.overflowX), vscroll = /auto|scroll/.test(cs.overflowY);
      if (!ell && !scroll && cs.display !== 'inline' && el.scrollWidth > el.clientWidth + 1) out.push('overflow ' + name(el));
      if (!vscroll && /hidden|clip/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2) out.push('vclip ' + name(el));
    });
  });
  console.log('AUDIT ' + (out.length ? out.length + ' :: ' + out.slice(0, 25).join(' | ') : 'OK'));
}

/* ---- Weather -> HUD widget + 3D environment -------------------------------------- */
startWeather($('wx'), function (alerts) { S.alerts = alerts; }, function (cur, pos) {
  if (pos) view.env.setPos(pos[0], pos[1]);
  view.env.setWeather(cur);
});

/* ---- Screen: fullscreen + keep awake --------------------------------------------- */
var lock = null;
function wake() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || lock) return;
  navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { lock = null; }); }).catch(function () {});
}
document.addEventListener('visibilitychange', wake);
document.addEventListener('pointerdown', wake);
wake();
$('btn-full').addEventListener('click', function () {
  if (document.fullscreenElement) return document.exitFullscreen();
  document.documentElement.requestFullscreen().then(function () {
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
  }).catch(function () {});
});

refresh();

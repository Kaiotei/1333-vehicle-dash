/* Vehicle Dash HUD - drive cluster, module sparklines, part callout card, build sheet. DOM only. */

var $ = function (id) { return document.getElementById(id); };
var NS = 'http://www.w3.org/2000/svg';
var REDLINE = 5200, RPM_MAX = 6000, SEGS = 30;

export function icon(n) { return '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }

export function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/* ---- Drive cluster ------------------------------------------------------- */
var ptr = null;
export function initGauges() {
  var lad = document.querySelector('.ladder');
  for (var v = 0; v <= 100; v += 5) {
    var y = 196 - v * 1.92, maj = v % 20 === 0;
    var l = document.createElementNS(NS, 'line');
    l.setAttribute('x1', maj ? 14 : 20); l.setAttribute('x2', 30); l.setAttribute('y1', y); l.setAttribute('y2', y);
    if (maj) l.setAttribute('class', 'maj');
    lad.appendChild(l);
    if (maj) {
      var t = document.createElementNS(NS, 'text');
      t.setAttribute('x', 0); t.setAttribute('y', y + 2.5); t.textContent = v;
      lad.appendChild(t);
    }
  }
  ptr = document.createElementNS(NS, 'polygon');
  ptr.setAttribute('points', '20,196 32,190 32,202');
  lad.appendChild(ptr);
  var segs = $('rpm-segs');
  for (var i = 0; i < SEGS; i++) {
    var s = document.createElement('i');
    if ((i + 1) * RPM_MAX / SEGS > REDLINE) s.className = 'red';
    segs.appendChild(s);
  }
  document.querySelectorAll('.vsegs').forEach(function (vs) { for (var j = 0; j < 10; j++) vs.appendChild(document.createElement('i')); });
}

export function updateGauges(live) {
  var spd = Math.max(0, live.speed || 0), rpm = Math.max(0, live.rpm || 0);
  $('spd').textContent = Math.round(spd);
  ptr && (ptr.style.transform = 'translateY(' + (-Math.min(spd, 100) * 1.92) + 'px)');
  $('rpm').textContent = Math.round(rpm / 10) * 10;
  var n = Math.round(rpm / RPM_MAX * SEGS);
  $('rpm-segs').querySelectorAll('i').forEach(function (s, i) {
    s.classList.toggle('on', i < n);
    s.classList.toggle('hot', (i + 1) * RPM_MAX / SEGS > 4200);
  });
  document.querySelectorAll('.vbar').forEach(function (b) {
    var v = live[b.dataset.k];
    b.querySelector('b').textContent = v == null ? '--' : Math.round(v) + '%';
    var k = v == null ? 0 : Math.round(v / 10);
    b.querySelectorAll('.vsegs i').forEach(function (s, i) { s.classList.toggle('on', i < k); });
  });
}

/* ---- Module sparklines --------------------------------------------------- */
var SPARK = { coolant: [100, 240, 222], volts: [11, 15.5, null], trim: [-25, 25, null], map: [15, 105, null], timing: [-5, 45, null], iat: [30, 160, null], o2s1: [0, 1, null] };
var COL = { ok: '#a7c06a', info: '#c9b48a', warn: '#ffb000', bad: '#ff4a32' };
export function spark(canvas, key, vals, level) {
  if (!canvas || !vals.length) return;
  var dpr = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  var g = canvas.getContext('2d'), r = SPARK[key] || [Math.min.apply(null, vals), Math.max.apply(null, vals) + 1e-6, null];
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  var y = function (v) { return h - 1 - (Math.max(r[0], Math.min(r[1], v)) - r[0]) / (r[1] - r[0]) * (h - 2); };
  g.strokeStyle = 'rgba(77,84,80,.9)'; g.lineWidth = 1;
  if (r[2] != null) { g.setLineDash([2, 2]); g.beginPath(); g.moveTo(0, y(r[2])); g.lineTo(w, y(r[2])); g.stroke(); g.setLineDash([]); }
  g.strokeStyle = COL[level] || COL.info; g.lineWidth = 1.4; g.beginPath();
  var step = w / Math.max(1, vals.length - 1);
  vals.forEach(function (v, i) { if (i) g.lineTo(i * step, y(v)); else g.moveTo(0, y(v)); });
  g.stroke();
  g.fillStyle = COL[level] || COL.info;
  g.fillRect(w - 3, y(vals[vals.length - 1]) - 1.5, 3, 3);
}

/* ---- Life meters --------------------------------------------------------- */
export function lifeMeter(n, used, cls) {
  var on = used == null ? 0 : Math.round(Math.min(1, used) * n), h = '<span class="' + cls + '">';
  for (var i = 0; i < n; i++) h += '<i' + (i < on ? ' class="on"' : '') + '></i>';
  return h + '</span>';
}

/* ---- Build sheet --------------------------------------------------------- */
export function sheetState(c) {
  if (c.consumable || !c.life[0]) return 'cons';
  if (c.level === 'bad') return 'bad';
  if (c.level === 'warn') return 'warn';
  return c.inst ? 'rep' : 'stock';
}
export function renderMini(list) {
  $('minisheet').innerHTML = list.filter(function (c) { return !c.consumable && c.life[0]; })
    .map(function (c) { return '<i data-st="' + sheetState(c) + '"></i>'; }).join('');
}

/* ---- Part callout card --------------------------------------------------- */
export function renderCard(c, pos, total, log, hasCatalog) {
  var card = $('card');
  if (card.hidden) { card.classList.remove('opening'); void card.offsetWidth; card.classList.add('opening'); }
  card.dataset.level = c.level;
  $('card-zone').textContent = c.zoneLabel;
  $('card-name').textContent = c.name;
  $('card-status').textContent = c.level === 'bad' ? 'Past estimated life' : c.level === 'warn' ? (c.inst ? 'Due soon' : 'Needs attention') : c.inst ? 'Healthy · replaced' : 'Original or unknown · inspect';
  $('card-inst').textContent = c.inst ? c.installed.replace('Installed ', '') : 'Unknown';
  $('card-due').textContent = c.dueText || (c.life[0] ? 'Inspect' : '-');
  $('card-life').outerHTML = lifeMeter(20, c.used, 'life20" id="card-life');
  $('card-lifecap').textContent = c.used != null ? Math.round(c.used * 100) + '% of ' + c.lifeText.replace('est. life ', 'est. ') : c.lifeText || '';
  $('card-pn').innerHTML = c.brand ? '<span>' + esc(c.brand) + '</span><em>' + (c.inst ? 'Installed' : 'Note') + '</em>' : '';
  $('card-log').innerHTML = log.slice(0, 3).map(function (e) {
    return '<div>' + esc(e.task) + '<small>' + esc(e.date || 'date unknown') + (e.miles != null ? ' · ' + Math.round(e.miles).toLocaleString() + ' mi' : '') + '</small></div>';
  }).join('');
  $('card-pos').textContent = pos + ' / ' + total;
  $('card-prev').hidden = $('card-next').hidden = $('card-pos').hidden = total < 2;
  $('card-also').innerHTML = hasCatalog ? '<button class="ib primary" data-cat="' + c.id + '" aria-label="Open catalog drawing" title="Catalog drawing">' + icon('book') + '</button>' : '';
  card.hidden = false;
}

/* Leader line from a screen point to the nearest edge of the card. */
export function drawLeader(p) {
  var svg = $('leader'), card = $('card');
  if (!p || card.hidden || !p.vis) { svg.classList.remove('on'); return; }
  var r = card.getBoundingClientRect();
  var ex = p.x < r.left ? r.left : p.x > r.right ? r.right : (p.x < (r.left + r.right) / 2 ? r.left : r.right);
  var ey = Math.max(r.top + 20, Math.min(r.bottom - 20, p.y));
  var mx = ex + (p.x < ex ? -28 : 28);
  svg.querySelector('polyline').setAttribute('points', p.x + ',' + p.y + ' ' + mx + ',' + ey + ' ' + ex + ',' + ey);
  var c = svg.querySelector('circle'); c.setAttribute('cx', p.x); c.setAttribute('cy', p.y);
  svg.classList.add('on');
}

/* Place the card on the opposite side of the screen from its anchor. */
export function placeCard(px) {
  var card = $('card'), W = innerWidth;
  if (px > W / 2) { card.style.left = 'calc(22vw + 26px)'; card.style.right = 'auto'; }
  else { card.style.right = 'calc(25vw + 26px)'; card.style.left = 'auto'; }
}

/* ---- Small canvas charts for history ------------------------------------- */
export function lineChart(canvas, series, opts) {
  var dpr = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  var g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  var pad = 22, all = [];
  series.forEach(function (s) { s.pts.forEach(function (p) { all.push(p); }); });
  if (!all.length) { g.fillStyle = '#c9b48a'; g.font = '13px "Saira Condensed", sans-serif'; g.fillText(opts.empty || 'No data yet', 10, h / 2); return; }
  var x0 = Math.min.apply(null, all.map(function (p) { return p[0]; })), x1 = Math.max.apply(null, all.map(function (p) { return p[0]; }));
  var y0 = opts.min != null ? opts.min : Math.min.apply(null, all.map(function (p) { return p[1]; }));
  var y1 = opts.max != null ? opts.max : Math.max.apply(null, all.map(function (p) { return p[1]; }));
  if (x1 === x0) x1 = x0 + 1; if (y1 === y0) y1 = y0 + 1;
  var X = function (v) { return pad + (v - x0) / (x1 - x0) * (w - pad - 6); };
  var Y = function (v) { return h - 14 - (v - y0) / (y1 - y0) * (h - 22); };
  g.strokeStyle = 'rgba(77,84,80,.8)'; g.fillStyle = '#c9b48a'; g.lineWidth = 1; g.font = '10px "Saira Condensed", sans-serif';
  [y0, (y0 + y1) / 2, y1].forEach(function (v) { g.beginPath(); g.moveTo(pad, Y(v)); g.lineTo(w, Y(v)); g.stroke(); g.fillText(v.toFixed(opts.dp || 0), 0, Y(v) + 3); });
  (opts.bands || []).forEach(function (b) { g.fillStyle = b.c; g.fillRect(pad, Y(b.hi), w - pad, Y(b.lo) - Y(b.hi)); });
  series.forEach(function (s) {
    g.strokeStyle = s.c; g.fillStyle = s.c; g.lineWidth = 1.6;
    if (s.bars) {
      var bw = Math.max(2, (w - pad) / Math.max(1, s.pts.length) - 2);
      s.pts.forEach(function (p) { g.fillRect(X(p[0]) - bw / 2, Y(p[1]), bw, Y(y0) - Y(p[1])); });
      return;
    }
    g.beginPath();
    s.pts.forEach(function (p, i) { if (i) g.lineTo(X(p[0]), Y(p[1])); else g.moveTo(X(p[0]), Y(p[1])); });
    g.stroke();
    if (s.dots) s.pts.forEach(function (p) { g.fillRect(X(p[0]) - 2, Y(p[1]) - 2, 4, 4); });
  });
}

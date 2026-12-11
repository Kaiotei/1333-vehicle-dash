// Place names as DOM text over the 3D canvas: crisp at any pixel ratio and untouched by
// post effects. Two kinds:
//   map   - fixed screen size, decluttered by priority like a map. A label already showing
//           wins ties and only hides on a clear overlap (hysteresis), so names do not flicker.
//   title - scales with distance like a sign in the world, no declutter.
// Labels hidden behind terrain fade out (occluded callback, staggered over frames).
// Styling lives in each page's CSS under .wl.

import * as THREE from 'three';

export function createLabels(layer, camera) {
  const list = [];
  const wp = new THREE.Vector3(), sp = new THREE.Vector3(), cam = new THREE.Vector3();
  const placed = [];
  let frame = 0;

  function add({ text, sub = '', prio = 0, id = null, kind = 'map', anchor, y = 0, tone = '', size = 1 }) {
    const el = document.createElement('div');
    el.className = `wl ${kind}${tone ? ' ' + tone : ''}`;
    const b = document.createElement('b'); b.textContent = text; el.appendChild(b);
    if (sub) { const s = document.createElement('span'); s.textContent = sub; el.appendChild(s); }
    layer.appendChild(el);
    const L = { el, prio, id, kind, anchor, y, size, k: list.length, fade: 0, shown: false, occ: false, on: false, x: 0, y2: 0, w: 0, h: 0, dist: 1, vis: true };
    list.push(L);
    return L;
  }

  function anchorPos(L, out) {
    if (L.anchor.isObject3D) L.anchor.getWorldPosition(out); else out.copy(L.anchor);
    out.y += L.y;
    return out;
  }

  // opts: { occluded(p, cam), mapOn, titleOn, pin: [ids] }
  function update(dt, opts = {}) {
    const { occluded, mapOn = 1, titleOn = 1, pin = [] } = opts;
    const W = innerWidth, H = innerHeight;
    const k = Math.min(1, dt * 8);
    camera.getWorldPosition(cam);
    frame++;

    for (const L of list) {
      if (!L.w) { L.w = L.el.offsetWidth / 2; L.h = L.el.offsetHeight / 2; }
      anchorPos(L, wp);
      L.dist = wp.distanceTo(cam);
      sp.copy(wp).project(camera);
      L.on = sp.z < 1 && sp.z > -1 && Math.abs(sp.x) < 1.1 && Math.abs(sp.y) < 1.1;
      L.x = (sp.x * 0.5 + 0.5) * W;
      L.y2 = (0.5 - sp.y * 0.5) * H;
      if (L.on && occluded && (frame + L.k) % 4 === 0) L.occ = occluded(wp, cam);
    }

    // map labels: pinned first, then by priority, showing labels before hidden ones
    placed.length = 0;
    const order = list.filter(L => L.kind === 'map').sort((a, b) => key(a, pin) - key(b, pin));
    for (const L of order) {
      let want = 0;
      if (mapOn > 0.01 && L.on && !L.occ) {
        const pad = L.shown ? 0.8 : 1.12;
        const w = L.w * pad, h = L.h * pad;
        if (!placed.some(q => Math.abs(q.x - L.x) < q.w + w && Math.abs(q.y - L.y2) < q.h + h)) {
          placed.push({ x: L.x, y: L.y2, w, h });
          want = mapOn;
        }
      }
      L.shown = want > 0;
      draw(L, want, k, 1);
    }

    const pxPer = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    for (const L of list) {
      if (L.kind !== 'title') continue;
      const want = L.on && !L.occ ? titleOn : 0;
      const s = THREE.MathUtils.clamp((L.size * pxPer) / L.dist / 40, 0.3, 2.4);
      draw(L, want, k, s);
    }
  }

  function key(L, pin) {
    if (L.id && pin.includes(L.id)) return -1;
    return L.prio * 2 + (L.shown ? 0 : 1);
  }

  function draw(L, want, k, s) {
    L.fade += (want - L.fade) * k;
    const vis = L.fade > 0.01;
    if (vis !== L.vis) { L.vis = vis; L.el.style.visibility = vis ? 'visible' : 'hidden'; }
    if (!vis) return;
    L.el.style.opacity = L.fade.toFixed(3);
    L.el.style.transform = `translate3d(${L.x.toFixed(1)}px, ${L.y2.toFixed(1)}px, 0) translate(-50%, -50%)${s !== 1 ? ` scale(${s.toFixed(3)})` : ''}`;
  }

  return { add, update, list };
}

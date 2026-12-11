// Quality tiers for the 3D worlds. The tier is picked from the device, can be overridden
// (saved per visitor), and in AUTO it steps down one tier at a time when frames run slow
// (the same idea as drei's PerformanceMonitor). It never steps back up on its own.

export const TIERS = {
  high:   { name: 'high',   dpr: 1.5,  density: 1,    shadows: 2048, bloom: 1,   lens: true },
  medium: { name: 'medium', dpr: 1.25, density: 0.7,  shadows: 1024, bloom: 0.5, lens: false },
  low:    { name: 'low',    dpr: 1,    density: 0.45, shadows: 0,    bloom: 0,   lens: false },
};
const ORDER = ['low', 'medium', 'high'];
const KEY = 'wk_quality';

function detect(renderer) {
  let tier = 'high';
  const cores = navigator.hardwareConcurrency || 8, mem = navigator.deviceMemory || 8;
  if (matchMedia('(pointer: coarse)').matches || cores <= 4 || mem <= 4) tier = 'medium';
  if (cores <= 2 || mem <= 2) tier = 'low';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|llvmpipe|software|basic render/i.test(name)) tier = 'low';
  } catch (e) { /* no renderer info: keep the guess */ }
  return tier;
}

function readMode() {
  try { const m = localStorage.getItem(KEY); return m && (m === 'auto' || TIERS[m]) ? m : 'auto'; }
  catch (e) { return 'auto'; }
}
function saveMode(m) {
  try { localStorage.setItem(KEY, m); } catch (e) { /* private window: session only */ }
}

export function createQuality(renderer) {
  let auto = detect(renderer);
  let mode = readMode();
  const fns = [];
  let acc = 0, frames = 0, slow = 0, grace = 4;

  const tierName = () => (mode === 'auto' ? auto : mode);
  const emit = () => { grace = 4; acc = frames = slow = 0; fns.forEach(f => f(TIERS[tierName()], mode)); };

  return {
    get tier() { return TIERS[tierName()]; },
    get mode() { return mode; },
    get autoTier() { return auto; },
    set(m) {
      if (m !== 'auto' && !TIERS[m]) return;
      const before = tierName();
      mode = m; saveMode(m);
      if (tierName() !== before) emit(); else fns.forEach(f => f(TIERS[tierName()], mode));
    },
    onChange(fn) { fns.push(fn); },
    // Feed the raw (unclamped) frame time every frame.
    frame(dt) {
      if (mode !== 'auto' || document.hidden || auto === 'low') return;
      if (grace > 0) { grace -= dt; return; }
      acc += Math.min(dt, 0.25); frames++;
      if (acc < 1) return;
      slow = acc / frames > 0.028 ? slow + 1 : 0;
      acc = frames = 0;
      if (slow >= 4) { auto = ORDER[ORDER.indexOf(auto) - 1]; emit(); }
    },
  };
}

/* Vehicle Dash environment: sky lit by the real sun position, off-road terrain with a tactical grid
   overlay that scrolls with road speed, and live weather (rain, snow, fog, storm, night).
   GLSL noise from lib/noise.js. */

import * as THREE from 'three';
import { GLSL_NOISE, makeNoise } from './lib/noise.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---- Sun position (low-precision solar ephemeris, after SunCalc) ---------- */
export function sunPosition(lat, lon, date) {
  const rad = Math.PI / 180, d = date.getTime() / 864e5 + 2440587.5 - 2451545;
  const M = (357.5291 + 0.98560028 * d) * rad;
  const C = (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * rad;
  const L = M + C + 102.9372 * rad + Math.PI, e = 23.4397 * rad;
  const dec = Math.asin(Math.sin(L) * Math.sin(e)), ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const H = (280.16 + 360.9856235 * d) * rad + lon * rad - ra, phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { alt: alt / rad, az };
}

/* Preview presets (settings "Environment" and ?env=). */
const PRESETS = {
  day:   { alt: 48, cloud: 0.15, code: 1, precip: 0, temp: 70, vis: 20000, wind: 6 },
  dusk:  { alt: 1.5, cloud: 0.3, code: 2, precip: 0, temp: 58, vis: 20000, wind: 4 },
  night: { alt: -28, cloud: 0.1, code: 0, precip: 0, temp: 48, vis: 20000, wind: 3 },
  rain:  { alt: 26, cloud: 0.95, code: 63, precip: 0.12, temp: 52, vis: 6000, wind: 14 },
  snow:  { alt: 18, cloud: 0.9, code: 73, precip: 0.05, snowfall: 0.4, temp: 27, vis: 2500, wind: 9 },
  fog:   { alt: 12, cloud: 0.75, code: 45, precip: 0, temp: 44, vis: 260, wind: 1 },
  storm: { alt: 22, cloud: 1, code: 95, precip: 0.3, temp: 66, vis: 4000, wind: 24 },
};

/* Sky colour keys by sun altitude (degrees). */
const KEYS = [
  [-18, '#060a12', '#141c28', '#2a3446'],
  [-6,  '#121b2c', '#5a4636', '#8a5a33'],
  [0,   '#22324c', '#c06a30', '#ff8e3c'],
  [8,   '#3b5c80', '#dca66a', '#ffbe78'],
  [22,  '#3a6ea3', '#b9c6cc', '#fff0d0'],
].map(k => [k[0], new THREE.Color(k[1]), new THREE.Color(k[2]), new THREE.Color(k[3])]);
function skyKeys(alt) {
  if (alt <= KEYS[0][0]) return KEYS[0].slice(1).map(c => c.clone());
  for (let i = 1; i < KEYS.length; i++) {
    if (alt <= KEYS[i][0]) {
      const t = sstep(KEYS[i - 1][0], KEYS[i][0], alt);
      return [1, 2, 3].map(j => KEYS[i - 1][j].clone().lerp(KEYS[i][j], t));
    }
  }
  return KEYS[KEYS.length - 1].slice(1).map(c => c.clone());
}

const SKY_VS = /* glsl */`
varying vec3 vDir;
void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`;
const SKY_FS = /* glsl */`
uniform vec3 uZenith, uHorizon, uGlow, uSun, uMoon; uniform float uStars, uSunVis, uTime, uCloud, uFlash, uDark;
varying vec3 vDir;
${GLSL_NOISE}
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(uZenith, uHorizon, pow(1. - max(h, 0.), 3.0));
  col = mix(col, uHorizon * .55, smoothstep(0., -0.25, h));
  float mu = max(dot(d, uSun), 0.);
  col += uGlow * (pow(mu, 6.) * 0.3 + pow(mu, 48.) * 0.5) * (1. - 0.6 * uCloud);
  col += vec3(1.2, 1.1, .95) * smoothstep(0.9994, 0.9998, mu) * 3. * uSunVis;
  float mm = max(dot(d, uMoon), 0.);
  col += vec3(.85, .9, 1.) * (smoothstep(0.99955, 0.9998, mm) * 1.4 + pow(mm, 60.) * .12) * uStars * (1. - uCloud * .85);
  if (uStars > 0.01 && h > -0.05) {
    vec3 sd = d * 300.; vec3 cell = floor(sd);
    float s = hash13(cell);
    float tw = 0.6 + 0.4 * sin(uTime * 2. + s * 60.);
    float star = step(0.9962, s) * smoothstep(0.45, 0.05, length(fract(sd) - 0.5)) * tw;
    col += vec3(0.95, 0.93, 0.88) * star * uStars * (1. - uCloud) * smoothstep(-0.05, 0.25, h) * 1.8;
  }
  if (h > 0.) {
    vec2 q = d.xz / (h + 0.12) * 1.1 + vec2(uTime * 0.006, uTime * 0.002);
    float c = smoothstep(0.62 - uCloud * 0.5, 0.92 - uCloud * 0.25, fbm(q * 1.3)) * smoothstep(0., 0.25, h);
    float cd = smoothstep(0.3, 0.8, fbm(q * 2.7 + 5.3));
    vec3 lit = mix(uHorizon, uGlow * 1.1, pow(mu, 2.) * .7 + .15) * (1. - uDark);
    vec3 shade = mix(uZenith * .6, uHorizon * .45, .4) * (1. - uDark * .7);
    col = mix(col, mix(shade, lit, cd * .55 + pow(mu, 2.) * .35), c * (.55 + uCloud * .4));
  }
  col += vec3(.8, .85, 1.) * uFlash * (.4 + .6 * smoothstep(-.1, .5, h));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* GPU-animated precipitation: drops wrap inside a box around the vehicle. */
function makeRain(n) {
  const pos = new Float32Array(n * 6), end = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 40 - 20, y = Math.random() * 18, z = Math.random() * 40 - 20;
    pos.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uWind: { value: new THREE.Vector2() }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color('#c9d2d6') } },
    vertexShader: `attribute float aEnd; uniform float uTime; uniform vec2 uWind; varying float vE;
      void main(){
        vec3 p = position; float sp = 15.;
        p.y = mod(p.y - uTime * sp, 18.);
        p.xz = mod(p.xz + uWind * (uTime * .9) + 20., 40.) - 20.;
        vec3 v = normalize(vec3(uWind.x, -sp, uWind.y));
        p -= v * aEnd * .55;
        vE = aEnd;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `uniform float uAlpha; uniform vec3 uColor; varying float vE;
      void main(){ gl_FragColor = vec4(uColor, uAlpha * (1. - vE * .7)); }`,
  });
  const l = new THREE.LineSegments(g, m);
  l.frustumCulled = false; l.visible = false;
  return l;
}
function makeSnow(n) {
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos.set([Math.random() * 40 - 20, Math.random() * 16, Math.random() * 40 - 20], i * 3); seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uWind: { value: new THREE.Vector2() }, uAlpha: { value: 0 } },
    vertexShader: `attribute float aSeed; uniform float uTime; uniform vec2 uWind;
      void main(){
        vec3 p = position; float t = uTime * (.7 + aSeed * .6);
        p.y = mod(p.y - t * 1.4, 16.);
        p.x += sin(t * 1.3 + aSeed * 40.) * .5; p.z += cos(t * 1.1 + aSeed * 30.) * .5;
        p.xz = mod(p.xz + uWind * uTime * .35 + 20., 40.) - 20.;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (2. + aSeed * 3.) * 60. / max(1., -mv.z);
      }`,
    fragmentShader: `uniform float uAlpha;
      void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard; gl_FragColor = vec4(vec3(.96, .97, 1.), uAlpha * smoothstep(.5, .15, d)); }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false; p.visible = false;
  return p;
}

/* Off-road pad: flat where the vehicle sits, rolling scrub hills further out. */
function makeTerrain(U) {
  const N = makeNoise(1999);
  const geo = new THREE.PlaneGeometry(240, 240, 200, 200);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  const dirt = new THREE.Color('#6a5841'), dry = new THREE.Color('#8a7656'), scrub = new THREE.Color('#4a5235'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    const hills = N.fbm2(x * 0.018, z * 0.018, 5), bump = N.fbm2(x * 0.6, z * 0.6, 3);
    const y = sstep(9, 70, r) * (hills * 16 + 2) + sstep(3.2, 7, r) * bump * 0.18;
    p.setY(i, y);
    const t = clamp(N.fbm2(x * 0.08 + 9, z * 0.08, 3) * 0.5 + 0.5, 0, 1);
    c.copy(dirt).lerp(dry, t).lerp(scrub, sstep(4, 30, r) * clamp(0.35 + hills * 0.8, 0, 0.85));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vWp;\nuniform float uTime, uScroll, uWet, uSnow, uHud, uSweep;\nuniform vec3 uGridC;\n' + GLSL_NOISE +
      sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 gp = vWp.xz; vec2 sp = gp + vec2(0., uScroll);
          float dC = length(gp);
          float n1 = fbm(sp * 1.1), n2 = vnoise(sp * 7.);
          vec3 grit = mix(vec3(.82), vec3(1.15), n1) * (.88 + .24 * n2);
          grit = mix(grit, vec3(1.35), step(.86, hash12(floor(sp * 38.))) * .45 * (1. - smoothstep(10., 30., dC)));
          float rut = (1. - smoothstep(.1, .24, abs(abs(gp.x) - .78))) * (1. - smoothstep(14., 40., dC));
          grit *= 1. - rut * (.28 + .12 * fbm(sp * 3.));
          diffuseColor.rgb *= grit;
          diffuseColor.rgb *= 1. - uWet * .42;
          float sn = uSnow * smoothstep(.3, .6, fbm(sp * .7) * .6 + uSnow * .55 - rut * .35);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .92, .95), clamp(sn, 0., 1.));`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, .18 + .2 * n2, uWet * (1. - clamp(sn, 0., 1.)) * (1. - rut * .3));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec2 g1 = abs(fract(sp - .5) - .5) / fwidth(sp);
            float minor = 1. - clamp(min(g1.x, g1.y), 0., 1.);
            vec2 sp5 = sp / 5.;
            vec2 g5 = abs(fract(sp5 - .5) - .5) / fwidth(sp5);
            float major = 1. - clamp(min(g5.x, g5.y), 0., 1.);
            float rr = abs(fract(dC / 3. + .5) - .5) * 3. / fwidth(dC);
            float ring = (1. - clamp(rr, 0., 1.)) * step(dC, 12.5);
            float sweep = exp(-pow((dC - uSweep) * 1.6, 2.));
            float fade = exp(-dC * .085) * step(1.6, dC);
            totalEmissiveRadiance += uGridC * fade * (uHud * (minor * .16 + major * .4 + ring * .55) + sweep * .3);
          }`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export function createEnv(scene, renderer, tier) {
  const U = {
    uTime: { value: 0 }, uScroll: { value: 0 }, uWet: { value: 0 }, uSnow: { value: 0 },
    uHud: { value: 0.6 }, uSweep: { value: 0 }, uGridC: { value: new THREE.Color('#c9b48a') },
  };
  const skyU = {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, 1, 0) },
    uStars: { value: 0 }, uSunVis: { value: 1 }, uTime: U.uTime, uCloud: { value: 0 }, uFlash: { value: 0 }, uDark: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), skyMat);
  dome.frustumCulled = false; dome.renderOrder = -10;
  scene.add(dome);

  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), skyMat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envKey = '';
  function refreshEnv() {
    const rt = pmrem.fromScene(envScene, 0.03, 0.1, 100);
    scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt;
  }

  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(10, 20, 8);
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xb9c6cc, 0x4a3f2e, 0.6);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2(0x8a8f8c, 0.004);

  const ground = makeTerrain(U);
  scene.add(ground);

  let rain = null, snow = null;
  function buildFx(density) {
    [rain, snow].forEach(o => { if (o) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); } });
    rain = makeRain(Math.round(2600 * density));
    snow = makeSnow(Math.round(2600 * density));
    scene.add(rain, snow);
  }
  buildFx(tier.density);

  let pos = [40.4, -79.9];          // fallback until GPS arrives (western PA)
  let live = null, override = 'auto', W = PRESETS.day;
  const info = { night: 0, day: 1, wet: 0, snow: 0, rain: 0, fog: 0, storm: false, mode: 'day' };
  let flash = 0, nextFlash = 3;

  function resolve() {
    if (override !== 'auto' && PRESETS[override]) return Object.assign({ mode: override }, PRESETS[override]);
    const s = sunPosition(pos[0], pos[1], new Date());
    const w = live || {};
    return {
      mode: 'live', alt: s.alt, az: s.az, cloud: (w.cloud_cover != null ? w.cloud_cover / 100 : 0.2),
      code: w.weather_code || 0, precip: w.precipitation || 0, snowfall: w.snowfall || 0,
      temp: w.temperature_2m != null ? w.temperature_2m : 60, vis: w.visibility != null ? w.visibility : 20000,
      wind: w.wind_speed_10m || 0, windDir: w.wind_direction_10m || 0,
    };
  }

  function apply() {
    W = resolve();
    const az = W.az != null ? W.az : 2.4, alt = W.alt;
    const ar = alt * Math.PI / 180;
    const sd = new THREE.Vector3(-Math.sin(az) * Math.cos(ar), Math.sin(ar), Math.cos(az) * Math.cos(ar)).normalize();
    skyU.uSun.value.copy(sd);
    skyU.uMoon.value.set(-sd.x, Math.abs(sd.y) * 0.8 + 0.25, -sd.z).normalize();
    const code = W.code;
    const isSnow = [71, 73, 75, 77, 85, 86].includes(code) || (W.snowfall > 0) || (W.precip > 0 && W.temp <= 33);
    const isRain = !isSnow && ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code) || W.precip > 0);
    info.storm = [95, 96, 99].includes(code);
    info.rain = isRain ? clamp(0.35 + W.precip * 6 + ([65, 82].includes(code) ? 0.3 : 0) + (info.storm ? 0.3 : 0), 0, 1) : 0;
    info.snow = isSnow ? clamp(0.45 + (W.snowfall || W.precip) * 2, 0, 1) : 0;
    info.fog = [45, 48].includes(code) ? 1 : clamp(1 - W.vis / 3000, 0, 1);
    info.wet = Math.max(info.rain, [51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code) ? 0.6 : 0);
    info.day = sstep(-8, 6, alt);
    info.night = 1 - sstep(-6, 2, alt);
    const cloud = clamp(Math.max(W.cloud, info.rain * 0.9, info.snow * 0.85, info.fog * 0.7), 0, 1);
    info.mode = info.storm ? 'storm' : info.snow ? 'snow' : info.rain ? 'rain' : info.fog > 0.5 ? 'fog' : info.night > 0.5 ? 'night' : alt < 8 ? 'dusk' : 'day';

    const [z, h, g] = skyKeys(alt);
    const lum = 0.25 + 0.75 * info.day;
    const grey = new THREE.Color('#5d6468').multiplyScalar(lum), greyH = new THREE.Color('#8b9294').multiplyScalar(lum);
    const ov = Math.pow(cloud, 1.4) * 0.85;
    z.lerp(grey, ov); h.lerp(greyH, ov);
    if (info.storm) { z.lerp(new THREE.Color('#1f2427'), 0.55); h.lerp(new THREE.Color('#3a4144'), 0.5); }
    if (info.fog > 0.3) { const fc = new THREE.Color('#9da3a2').multiplyScalar(lum); z.lerp(fc, info.fog * 0.6); h.lerp(fc, info.fog * 0.85); }
    skyU.uZenith.value.copy(z); skyU.uHorizon.value.copy(h); skyU.uGlow.value.copy(g);
    skyU.uCloud.value = cloud; skyU.uDark.value = info.storm ? 0.6 : info.rain * 0.3;
    skyU.uStars.value = info.night; skyU.uSunVis.value = sstep(-1, 2, alt) * (1 - cloud * 0.85);

    // lights: sun by day, cool moon at night, both dimmed by cloud
    const moon = info.night > 0.5;
    const dir = moon ? skyU.uMoon.value : sd;
    sun.position.copy(dir).multiplyScalar(30);
    sun.color.set(moon ? '#9fb3d1' : alt < 8 ? '#ffc08a' : '#fff4e2');
    sun.intensity = moon ? 0.95 * (1 - cloud * 0.5) : (0.4 + 2.4 * info.day) * (1 - cloud * 0.65);
    hemi.color.copy(h).lerp(new THREE.Color('#ffffff'), 0.2).lerp(new THREE.Color('#a9bbd6'), info.night * 0.85);   // soft moonlight wash at night
    hemi.groundColor.set(info.snow ? '#9aa0a6' : '#4a3f2e').lerp(new THREE.Color('#3b4048'), info.night * 0.6);
    info.hemiBase = 0.3 + 0.5 * info.day + info.night * 0.6;
    hemi.intensity = info.hemiBase;
    renderer.toneMappingExposure = 0.9 + 0.2 * info.day;

    scene.fog.color.copy(h);
    scene.fog.density = 0.004 + info.fog * 0.07 + info.rain * 0.01 + info.snow * 0.018;

    U.uWet.value = info.wet; U.uSnow.value = info.snow;
    U.uHud.value = 0.35 + 0.9 * info.night;
    rain.visible = info.rain > 0; rain.material.uniforms.uAlpha.value = 0.18 + info.rain * 0.3;
    snow.visible = info.snow > 0; snow.material.uniforms.uAlpha.value = 0.55 + info.snow * 0.4;
    const wr = (W.windDir || 200) * Math.PI / 180, ws = Math.min(W.wind || 0, 40) * 0.12;
    rain.material.uniforms.uWind.value.set(Math.sin(wr) * ws, Math.cos(wr) * ws);
    snow.material.uniforms.uWind.value.copy(rain.material.uniforms.uWind.value);

    const key = [Math.round(alt / 2), Math.round(cloud * 10), info.mode].join('|');
    if (key !== envKey) { envKey = key; refreshEnv(); }
  }

  apply();
  setInterval(apply, 60000);      // sun moves; re-evaluate each minute

  return {
    info,
    get weather() { return W; },
    setWeather(cur) { live = cur; apply(); },
    setPos(lat, lon) { pos = [lat, lon]; apply(); },
    setOverride(m) { override = m || 'auto'; apply(); },
    setDensity(d) { buildFx(d); apply(); },
    setHud(k) { U.uHud.value = (0.35 + 0.9 * info.night) * k; },
    sweep(r) { U.uSweep.value = r; },
    update(dt, t, speedMs) {
      U.uTime.value = t;
      U.uScroll.value += speedMs * dt;
      if (U.uSweep.value < 40) U.uSweep.value += dt * 6;
      rain.material.uniforms.uTime.value = t;
      snow.material.uniforms.uTime.value = t;
      if (info.storm) {
        nextFlash -= dt;
        if (nextFlash <= 0) { flash = 1; nextFlash = 3 + Math.random() * 9; }
      }
      flash = Math.max(0, flash - dt * (flash > 0.6 ? 2 : 5));
      const f = flash > 0.05 ? flash * (0.6 + 0.4 * Math.sin(t * 60)) : 0;
      skyU.uFlash.value = f;
      hemi.intensity = info.hemiBase + f * 2.5;
    },
  };
}

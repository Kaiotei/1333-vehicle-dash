/* Vehicle Dash scene: the vehicle on its off-road pad, schematic internals built to SUV dimensions and
   aligned to the model's own wheels, X-RAY and CUT views, lights that switch on at night,
   exhaust that reacts to the engine, and a camera that chases when driving. */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createQuality, TIERS } from './lib/quality.js';
import { createPost } from './lib/post.js';
import { createLabels } from './lib/labels.js';
import { createEnv } from './env.js?v=1';
import { VEHICLE, ZONES, COMPONENTS } from './vehicle-data.js?v=1';

const LENGTH = 4.6; /* the stand-in SUV is ~4.6 m long; model is scaled to this (metres) */

/* Paint from setup; with the two-tone option, a black lower body up to the beltline. */
const CHAMPAGNE = VEHICLE.paint;
const BEDLINER = 0x161616;
/* Hood panel in the model's stock frame (metres), measured from model.glb: the hood ends at |x| 0.76, nose at 0.95 m. */
const HOOD_X = 0.765, HOOD_Y = 0.94;
/* Body lift from setup, in inches. Tire size comes from Settings through setTires(). */
const LIFT = VEHICLE.lift * 0.0254;
/* Rear sag at the rear axle: none normally; camp mode adds ~75 lb of kayak + bike (estimate). */
const SAG_TOOLS = 0, SAG_CAMP = 0.006;

/* Model faces +Z. With +Y up, the vehicle's left (driver, LHD) is +X. */
const DRIVER = 1;

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* The liner line is a table of heights along the body (uCut, 32 bins over uZ), measured from the window
   glass, in the body's own frame (uBodyInv) so lift, sag and flip never move it. Ahead of the windshield
   (uWs) everything is liner except the hood panel. */
const N_CUT = 32;
function paint(root, U) {
  var done = {};
  root.traverse(function (o) {
    if (!o.isMesh) return;
    var m = o.material;
    if (done[m.uuid]) return;
    if (m.name === 'material') { done[m.uuid] = true; m.color.setHex(0x141414); m.metalness = 0.3; m.roughness = 0.45; m.needsUpdate = true; return; }  // black rims
    if (!/^carpaint/.test(m.name)) return;
    done[m.uuid] = true;
    m.color.setHex(CHAMPAGNE);
    m.metalness = 0.55;
    m.roughness = 0.35;
    m.onBeforeCompile = function (sh) {
      sh.uniforms.uCut = U.uCut; sh.uniforms.uZ = U.uZ; sh.uniforms.uWs = U.uWs; sh.uniforms.uBodyInv = U.uBodyInv;
      sh.vertexShader = 'uniform mat4 uBodyInv;\nvarying vec3 vBody;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nvBody = (uBodyInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'uniform float uCut[' + N_CUT + '];\nuniform vec2 uZ;\nuniform float uWs;\nvarying vec3 vBody;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' +
          'float fz = clamp((vBody.z - uZ.x) / (uZ.y - uZ.x), 0.0, 1.0) * ' + (N_CUT - 1).toFixed(1) + ';\n' +
          'int i0 = int(floor(fz)); int i1 = min(i0 + 1, ' + (N_CUT - 1) + ');\n' +
          'float cutY = vBody.z > uWs ? 9.0 : mix(uCut[i0], uCut[i1], fz - float(i0));\n' +
          'bool hood = vBody.z > uWs - 0.12 && abs(vBody.x) < ' + HOOD_X.toFixed(3) + ' && vBody.y > ' + HOOD_Y.toFixed(3) + ';\n' +
          'bool liner = ' + (VEHICLE.twoTone ? 'vBody.y < cutY && !hood' : 'false') + ';\nif (liner) diffuseColor.rgb = vec3(' +
          new THREE.Color(BEDLINER).toArray().map(function (c) { return c.toFixed(4); }).join(',') + ');')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (liner) roughnessFactor = 0.95;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (liner) metalnessFactor = 0.0;');
    };
    m.needsUpdate = true;
  });
}

/* ---- Schematic internals ------------------------------------------------- */
/* Each entry: id, name, zone, cid (component in vehicle-data COMPONENTS, or null for factory parts). */
export const PARTS3D = [
  { id: 'fAxle', name: 'Front axle', zone: 'drivetrain', cid: null, spec: 'Gear oil grade per the manual' },
  { id: 'rAxle', name: 'Rear axle', zone: 'drivetrain', cid: null, spec: 'Gear oil grade per the manual' },
  { id: 'engine', name: 'Engine', zone: 'engine', cid: null, spec: VEHICLE.engine },
  { id: 'coil', name: 'Ignition coils', zone: 'engine', cid: 'coil' },
  { id: 'manifold', name: 'Exhaust manifold', zone: 'exhaust', cid: 'manifold' },
  { id: 'trans', name: 'Transmission', zone: 'drivetrain', cid: 'trans' },
  { id: 'tcase', name: 'Transfer case', zone: 'drivetrain', cid: null, spec: 'Fluid type per the manual' },
  { id: 'fShaft', name: 'Front driveshaft', zone: 'drivetrain', cid: 'ujoints' },
  { id: 'rShaft', name: 'Rear driveshaft', zone: 'drivetrain', cid: 'ujoints' },
  { id: 'fLower', name: 'Front lower control arms', zone: 'steering', cid: 'fca' },
  { id: 'fUpper', name: 'Front upper control arms', zone: 'steering', cid: 'fca' },
  { id: 'fSpring', name: 'Front springs', zone: 'steering', cid: 'fsprings' },
  { id: 'fShock', name: 'Front shocks', zone: 'steering', cid: 'fshocks' },
  { id: 'trackbar', name: 'Track bar', zone: 'steering', cid: 'trackbar' },
  { id: 'fSway', name: 'Front sway bar + links', zone: 'steering', cid: 'fsway' },
  { id: 'tierod', name: 'Tie rod', zone: 'steering', cid: 'tierods' },
  { id: 'draglink', name: 'Drag link', zone: 'steering', cid: 'draglink' },
  { id: 'damper', name: 'Steering damper', zone: 'steering', cid: 'damper' },
  { id: 'gear', name: 'Steering gear', zone: 'steering', cid: null, spec: 'Power steering gear. Use the fluid the manual names' },
  { id: 'balljoint', name: 'Ball joints', zone: 'steering', cid: 'balljoints' },
  { id: 'rLower', name: 'Rear lower control arms', zone: 'rear', cid: 'rca' },
  { id: 'rUpper', name: 'Rear upper control arm', zone: 'rear', cid: 'rca' },
  { id: 'rSpring', name: 'Rear springs', zone: 'rear', cid: 'rsprings' },
  { id: 'rShock', name: 'Rear shocks', zone: 'rear', cid: 'rshocks' },
  { id: 'rSway', name: 'Rear sway bar', zone: 'rear', cid: 'rsway' },
  { id: 'fRotor', name: 'Front rotors & calipers', zone: 'brakes', cid: 'fbrakes' },
  { id: 'rRotor', name: 'Rear rotors & calipers', zone: 'brakes', cid: 'rbrakes' },
  { id: 'cat', name: 'Catalytic converter', zone: 'exhaust', cid: 'cat' },
  { id: 'pipe', name: 'Exhaust pipe + resonator', zone: 'exhaust', cid: null, spec: 'Down pipe, resonator and tailpipe' },
  { id: 'muffler', name: 'Muffler', zone: 'exhaust', cid: 'muffler' },
  { id: 'tank', name: 'Fuel tank + pump', zone: 'drivetrain', cid: 'fuelpump' },
  { id: 'skid', name: 'Fuel tank skid plate', zone: 'drivetrain', cid: 'skid' },
  { id: 'radiator', name: 'Radiator', zone: 'cooling', cid: 'radiator' },
  { id: 'fan', name: 'Radiator fan', zone: 'cooling', cid: 'fanclutch' },
  { id: 'wpump', name: 'Water pump', zone: 'cooling', cid: 'wpump' },
  { id: 'belt', name: 'Serpentine belt drive', zone: 'engine', cid: 'belt' },
  { id: 'alt', name: 'Alternator', zone: 'electrical', cid: 'alt' },
  { id: 'battery', name: 'Battery', zone: 'electrical', cid: 'battery' },
  { id: 'starter', name: 'Starter', zone: 'electrical', cid: 'starter' },
  { id: 'psteer', name: 'Power steering pump', zone: 'steering', cid: 'psteer' },
  { id: 'tires', name: 'Tires', zone: 'brakes', cid: 'tires' },
];
const P3 = Object.fromEntries(PARTS3D.map(p => [p.id, p]));

const STATUS_COL = { ok: new THREE.Color('#c9b48a').multiplyScalar(0.75), info: new THREE.Color('#8f8a78'), warn: new THREE.Color('#ffb000').multiplyScalar(2.2), bad: new THREE.Color('#ff4a32').multiplyScalar(2.6) };

function buildInternals(W) {
  /* W: { tx, wr, zF, zR, len, wid, hgt } in holder-local metres. */
  const g = new THREE.Group();
  const UP = new THREE.Vector3(0, 1, 0);
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b403c, metalness: 0.65, roughness: 0.45, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23262a, metalness: 0.4, roughness: 0.6, flatShading: true });
  const reg = {};
  const s = DRIVER, y0 = W.wr, L = W.lift || 0;   // L: body lift; frame-side ends and chassis parts ride up by it
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  function add(id, geo, pos, mat) {
    const m = new THREE.Mesh(geo, mat || metal);
    if (pos) m.position.copy(pos);
    m.userData.part = id;
    (reg[id] = reg[id] || []).push(m);
    g.add(m);
    return m;
  }
  function rod(id, a, b, r, mat) {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    const m = add(id, new THREE.CylinderGeometry(r, r, len, 10), a.clone().add(b).multiplyScalar(0.5), mat);
    m.quaternion.setFromUnitVectors(UP, d.normalize());
    return m;
  }
  function box(id, w, h, l, pos, mat) { return add(id, new THREE.BoxGeometry(w, h, l), pos, mat); }
  function coil(id, x, z, yb, yt, R) {
    const pts = [], turns = 6;
    for (let i = 0; i <= turns * 24; i++) {
      const t = i / (turns * 24), a = t * turns * Math.PI * 2;
      pts.push(V(x + Math.cos(a) * R, yb + (yt - yb) * t, z + Math.sin(a) * R));
    }
    add(id, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 24, 0.014, 6), null);
    add(id, new THREE.CylinderGeometry(R + 0.02, R + 0.02, 0.05, 16), V(x, yt + 0.025, z), dark); // 2" spacer
  }

  const tx = W.tx, zF = W.zF, zR = W.zR, wr = W.wr;
  const knuckle = tx - 0.16;
  // front axle - Dana 30, diff offset to the driver side
  rod('fAxle', V(-knuckle, y0, zF), V(knuckle, y0, zF), 0.045);
  add('fAxle', new THREE.SphereGeometry(0.15, 14, 10), V(s * 0.22, y0, zF + 0.02)).scale.set(1, 0.9, 1.1);
  // rear axle - Dana 35, centre diff
  rod('rAxle', V(-knuckle, y0, zR), V(knuckle, y0, zR), 0.05);
  add('rAxle', new THREE.SphereGeometry(0.16, 14, 10), V(0, y0, zR)).scale.set(1, 0.95, 1.1);

  // brakes - rotors inboard of the wheels
  [-1, 1].forEach(k => {
    const fr = add('fRotor', new THREE.CylinderGeometry(wr * 0.62, wr * 0.62, 0.03, 24), V(k * (tx - 0.2), y0, zF), dark); fr.rotation.z = Math.PI / 2;
    const rr = add('rRotor', new THREE.CylinderGeometry(wr * 0.58, wr * 0.58, 0.025, 24), V(k * (tx - 0.2), y0, zR), dark); rr.rotation.z = Math.PI / 2;
    box('fRotor', 0.06, 0.12, 0.1, V(k * (tx - 0.24), y0 + wr * 0.45, zF - 0.1));
    box('rRotor', 0.05, 0.1, 0.09, V(k * (tx - 0.24), y0 + wr * 0.42, zR - 0.1));
    add('balljoint', new THREE.SphereGeometry(0.04, 10, 8), V(k * knuckle, y0 + 0.13, zF));
    add('balljoint', new THREE.SphereGeometry(0.04, 10, 8), V(k * knuckle, y0 - 0.12, zF));
  });

  // front 4-link
  [-1, 1].forEach(k => {
    rod('fLower', V(k * 0.46, y0 - 0.09, zF - 0.02), V(k * 0.42, y0 + 0.02 + L, zF - 0.78), 0.026);
    rod('fUpper', V(k * 0.34, y0 + 0.17, zF - 0.06), V(k * 0.38, y0 + 0.27 + L, zF - 0.55), 0.022);
    coil('fSpring', k * (knuckle - 0.12), zF - 0.04, y0 + 0.08, y0 + 0.56 + L, 0.075);
    rod('fShock', V(k * (knuckle - 0.02), y0 - 0.05, zF + 0.12), V(k * (knuckle - 0.06), y0 + 0.6 + L, zF + 0.08), 0.024, dark);
    rod('fSway', V(k * (knuckle - 0.2), y0 + 0.08, zF + 0.16), V(k * (knuckle - 0.22), y0 + 0.36 + L, zF + 0.3), 0.012);
  });
  rod('fSway', V(-(knuckle - 0.22), y0 + 0.36 + L, zF + 0.3), V(knuckle - 0.22, y0 + 0.36 + L, zF + 0.3), 0.016);
  // track bar: axle bracket on the passenger side to the frame on the driver side
  rod('trackbar', V(-s * (knuckle - 0.1), y0 - 0.02, zF - 0.1), V(s * (knuckle - 0.16), y0 + 0.1 + L, zF - 0.12), 0.02);
  // steering: gear on the driver frame rail, drag link to the passenger knuckle, tie rod knuckle to knuckle
  box('gear', 0.14, 0.14, 0.18, V(s * (tx - 0.42), y0 + 0.16 + L, zF + 0.32));
  rod('draglink', V(s * (tx - 0.42), y0 + 0.04 + L, zF + 0.24), V(-s * (knuckle - 0.05), y0 + 0.06, zF + 0.16), 0.018);
  rod('tierod', V(-knuckle + 0.03, y0 - 0.02, zF + 0.17), V(knuckle - 0.03, y0 - 0.02, zF + 0.17), 0.018);
  rod('damper', V(-knuckle + 0.25, y0 + 0.02, zF + 0.21), V(knuckle - 0.3, y0 + 0.02, zF + 0.21), 0.026, dark);

  // rear: two lower arms, one upper A-arm to the diff
  [-1, 1].forEach(k => {
    rod('rLower', V(k * 0.5, y0 - 0.09, zR + 0.02), V(k * 0.46, y0 + 0.01 + L, zR + 0.78), 0.028);
    rod('rUpper', V(0, y0 + 0.19, zR + 0.04), V(k * 0.36, y0 + 0.3 + L, zR + 0.62), 0.022);
    coil('rSpring', k * (knuckle - 0.16), zR - 0.04, y0 + 0.08, y0 + 0.52 + L, 0.08);
    rod('rShock', V(k * (knuckle - 0.04), y0 - 0.05, zR - 0.16), V(k * (knuckle - 0.1), y0 + 0.58 + L, zR - 0.26), 0.024, dark);
  });
  rod('rSway', V(-(knuckle - 0.2), y0 + 0.05, zR - 0.22), V(knuckle - 0.2, y0 + 0.05, zR - 0.22), 0.015);
  add('rUpper', new THREE.SphereGeometry(0.04, 10, 8), V(0, y0 + 0.19, zR + 0.04));

  // powertrain - 4.0 I6 sits just behind the front axle line (frame-mounted: rides up with the lift)
  const ey = y0 + 0.42 + L;
  box('engine', 0.36, 0.42, 0.78, V(0, ey, zF - 0.12));
  box('engine', 0.32, 0.12, 0.74, V(0, ey + 0.27, zF - 0.12), dark);
  box('coil', 0.08, 0.05, 0.62, V(0.02, ey + 0.36, zF - 0.12));
  rod('manifold', V(s * 0.22, ey + 0.08, zF + 0.18), V(s * 0.22, ey + 0.08, zF - 0.42), 0.04, dark);
  add('trans', new THREE.CylinderGeometry(0.17, 0.12, 0.68, 12), V(0, y0 + 0.3 + L, zF - 0.86)).rotation.x = Math.PI / 2;
  box('tcase', 0.34, 0.26, 0.24, V(0, y0 + 0.18 + L, zF - 1.32));
  rod('fShaft', V(s * 0.12, y0 + 0.12 + L, zF - 1.2), V(s * 0.2, y0 + 0.02, zF - 0.1), 0.028);
  rod('rShaft', V(0, y0 + 0.14 + L, zF - 1.46), V(0, y0 + 0.05, zR + 0.15), 0.035);
  box('starter', 0.1, 0.1, 0.18, V(-s * 0.2, y0 + 0.28 + L, zF - 0.5), dark);

  // front of the bay
  box('radiator', 0.72, 0.5, 0.06, V(0, ey + 0.05, zF + 0.62));
  add('fan', new THREE.CylinderGeometry(0.2, 0.2, 0.05, 14), V(0, ey + 0.03, zF + 0.5), dark).rotation.x = Math.PI / 2;
  add('wpump', new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), V(0, ey - 0.02, zF + 0.34)).rotation.x = Math.PI / 2;
  add('belt', new THREE.TorusGeometry(0.17, 0.012, 6, 30), V(0, ey - 0.02, zF + 0.3), dark);
  add('alt', new THREE.CylinderGeometry(0.075, 0.075, 0.12, 12), V(-s * 0.2, ey + 0.08, zF + 0.24)).rotation.x = Math.PI / 2;
  add('psteer', new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10), V(s * 0.2, ey + 0.04, zF + 0.26)).rotation.x = Math.PI / 2;
  box('battery', 0.26, 0.22, 0.18, V(s * (tx - 0.36), ey + 0.12, zF + 0.5), dark);

  // exhaust: manifold -> head pipe -> cat -> muffler -> tailpipe out the back
  const ex = s * 0.26, yb = y0 + L;
  rod('pipe', V(ex, ey - 0.05, zF - 0.42), V(ex, yb + 0.02, zF - 0.62), 0.03, dark);
  rod('pipe', V(ex, yb + 0.02, zF - 0.62), V(ex, yb + 0.02, zF - 0.9), 0.03, dark);
  add('cat', new THREE.CapsuleGeometry(0.08, 0.3, 4, 10), V(ex, yb + 0.02, zF - 1.08)).rotation.x = Math.PI / 2;
  rod('pipe', V(ex, yb + 0.02, zF - 1.26), V(ex + s * 0.04, yb + 0.03, zF - 1.55), 0.03, dark);
  add('pipe', new THREE.CapsuleGeometry(0.065, 0.22, 4, 10), V(ex + s * 0.05, yb + 0.03, zF - 1.72), dark).rotation.x = Math.PI / 2; // resonator (catalog 011)
  rod('pipe', V(ex + s * 0.06, yb + 0.03, zF - 1.88), V(ex + s * 0.08, yb + 0.04, zR + 0.72), 0.03, dark);
  add('muffler', new THREE.CapsuleGeometry(0.11, 0.36, 4, 12), V(ex + s * 0.08, yb + 0.05, zR + 0.48)).rotation.x = Math.PI / 2;
  rod('pipe', V(ex + s * 0.08, yb + 0.05, zR + 0.24), V(ex + s * 0.08, yb + 0.3, zR - 0.05), 0.026, dark);
  rod('pipe', V(ex + s * 0.08, yb + 0.3, zR - 0.05), V(s * 0.55, yb - 0.05, -W.len / 2 + 0.08), 0.026, dark);

  // fuel tank behind the rear axle, skid plate under it
  box('tank', 0.95, 0.24, 0.55, V(0, yb + 0.1, zR - 0.62));
  box('skid', 1.0, 0.02, 0.6, V(0, yb - 0.04, zR - 0.62), dark);

  // engine bay: gather into one group, scale toward the front axle so it reads smaller and
  // always sits below the measured hood line (no parts poking through the sheet metal)
  const BAY = ['engine', 'coil', 'manifold', 'radiator', 'fan', 'wpump', 'belt', 'alt', 'psteer', 'battery', 'starter'];
  const bay = new THREE.Group(); g.add(bay);
  BAY.forEach(id => (reg[id] || []).forEach(m => bay.attach(m)));
  const bb = new THREE.Box3().setFromObject(bay), piv = V(0, y0, zF);
  let k = 0.8;
  const top = piv.y + (bb.max.y - piv.y) * k;
  if (W.hoodY && top > W.hoodY - 0.07) k *= (W.hoodY - 0.07 - piv.y) / (top - piv.y);
  bay.children.forEach(m => { m.position.sub(piv).multiplyScalar(k).add(piv); m.scale.multiplyScalar(k); });

  // status edge lines per part (shared material per part so recolouring is one write)
  const lineMats = {};
  Object.keys(reg).forEach(id => {
    lineMats[id] = new THREE.LineBasicMaterial({ color: STATUS_COL.ok.clone(), transparent: true, opacity: 0.85, toneMapped: false });
    reg[id].forEach(m => {
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), lineMats[id]));
    });
  });
  return { group: g, reg, lineMats, tailpipe: V(s * 0.55, y0 + L - 0.05, -W.len / 2 + 0.05) };
}

/* ---- Hologram material for X-RAY ----------------------------------------- */
function holoMaterial(U) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending,
    uniforms: U,
    vertexShader: `varying vec3 vN, vV, vW;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mv = viewMatrix * w;
        vN = normalize(mat3(viewMatrix) * mat3(modelMatrix) * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime, uSweep; uniform vec3 uColor, uHot; varying vec3 vN, vV, vW;
      void main(){
        float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float lines = .8 + .2 * smoothstep(.15, .45, abs(fract(vW.y * 3.) - .5));   // static soft bands - no shimmer
        float sweep = exp(-pow((vW.z - uSweep) * 4., 2.));
        vec3 c = uColor * (.035 + f * .42) * lines + uHot * sweep * .22;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
}

/* ---- Small sprite textures ------------------------------------------------ */
function glowTex() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createScene(opts) {
  const host = opts.host;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.localClippingEnabled = true;
  host.appendChild(renderer.domElement);
  const quality = createQuality(renderer);
  let tier = quality.tier;
  renderer.setPixelRatio(Math.min(devicePixelRatio, tier.dpr));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.1, 900);
  camera.position.set(7.2, 2.8, 7.4);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.enablePan = false;
  controls.minDistance = 4; controls.maxDistance = 18;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, 0.9, 0);
  controls.autoRotateSpeed = 0.35;
  /* Short eased camera moves (no lifted arc). A drag cancels a move so the two never fight. */
  let fl = null;
  const flight = {
    cancel() { fl = null; },
    fly(p, tg, o) { fl = { s: 0, d: reduced ? 0.001 : (o && o.dur) || 0.9, p0: camera.position.clone(), p1: p.clone(), t0: controls.target.clone(), t1: tg.clone() }; },
    update(dt) {
      if (!fl) return false;
      fl.s = Math.min(1, fl.s + dt / fl.d);
      const e = fl.s < 0.5 ? 4 * fl.s * fl.s * fl.s : 1 - Math.pow(-2 * fl.s + 2, 3) / 2;
      camera.position.lerpVectors(fl.p0, fl.p1, e);
      controls.target.lerpVectors(fl.t0, fl.t1, e);
      if (fl.s >= 1) fl = null;
      return true;
    },
  };
  controls.addEventListener('start', () => flight.cancel());

  const env = createEnv(scene, renderer, tier);
  const post = createPost(renderer, scene, camera, { bloom: { strength: 0.42, radius: 0.3, threshold: 0.92 }, lens: 'none', tint: '#1c1f1d', vignette: 0.55, grain: 0.035 });
  post.build(tier);
  quality.onChange(t => {
    tier = t;
    renderer.setPixelRatio(Math.min(devicePixelRatio, t.dpr));
    renderer.setSize(innerWidth, innerHeight);
    post.build(t); env.setDensity(t.density);
  });

  const labels = createLabels(opts.labels, camera);
  /* Part labels start as small dots. Tapping a dot expands its name; tapping the name opens the part.
     With "all labels" on, every name shows and a tap opens the part directly. */
  let labelsOn = false;
  function remeasure(L) { L.w = 0; }
  function wireLabel(L, key) {
    L.el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (labelsOn || L.el.classList.contains('open')) { opts.onPick(key); return; }
      labels.list.forEach(o => { if (o.el.classList.contains('open')) { o.el.classList.remove('open'); remeasure(o); } });
      L.el.classList.add('open'); remeasure(L);
    });
  }
  const holder = new THREE.Group();          // flip + pitch + shake
  scene.add(holder);
  const dims = new THREE.Vector3(1.9, 1.8, LENGTH);

  // contact shadow
  const shadowCv = document.createElement('canvas'); shadowCv.width = 64; shadowCv.height = 128;
  { const g = shadowCv.getContext('2d'), gr = g.createRadialGradient(32, 64, 4, 32, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 128); }
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCv), transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015;
  scene.add(blob);


  // lights
  const gTex = glowTex();
  const heads = [], tails = [], headSpots = [];
  const hu = { uTime: { value: 0 }, uSweep: { value: -10 }, uColor: { value: new THREE.Color('#c9b48a').multiplyScalar(0.72) }, uHot: { value: new THREE.Color('#ffb000').multiplyScalar(0.7) } };
  const holo = holoMaterial(hu);

  // exhaust pool
  const EX = 90, exPos = new Float32Array(EX * 3), exA = new Float32Array(EX), exS = new Float32Array(EX);
  const exP = Array.from({ length: EX }, () => ({ life: 0, max: 1, v: new THREE.Vector3(), p: new THREE.Vector3(), s: 1 }));
  const exGeo = new THREE.BufferGeometry();
  exGeo.setAttribute('position', new THREE.BufferAttribute(exPos, 3));
  exGeo.setAttribute('aA', new THREE.BufferAttribute(exA, 1));
  exGeo.setAttribute('aS', new THREE.BufferAttribute(exS, 1));
  const exMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uMap: { value: gTex }, uC: { value: new THREE.Color('#b9b4aa') } },
    vertexShader: `attribute float aA, aS; varying float vA; void main(){ vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = aA > 0. ? aS * 220. / max(.5, -mv.z) : 0.; }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uC; varying float vA; void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(uC, t.a * vA * .45); }`,
  });
  const exPts = new THREE.Points(exGeo, exMat); exPts.frustumCulled = false; scene.add(exPts);
  let exAlive = 0, exAcc = 0, tailLocal = new THREE.Vector3(0.6, 0.3, -2.3);

  // state
  let pool = null;
  let model = null, inner = null, bodyMeshes = [], tireMeshes = [], origMat = new Map();
  // body and running gear ride separate rigs: the body takes the lift and load sag, the wheels the tire size
  let bodyRig = null, wheelRig = null, tirePrep = null, tireD = 1, tireW = 1, tireLift = 0;
  let campT = 0, campK = 0, camp = null, fit = null, led = null;
  let axF = 1.35, axR = -1.35, axY = 0.37;
  const paintU = { uCut: { value: new Float32Array(N_CUT).fill(0.98) }, uZ: { value: new THREE.Vector2(-2.3, 2.3) }, uWs: { value: 9 }, uBodyInv: { value: new THREE.Matrix4() } };
  let mode = 'normal', cutX = 0, flipped = false, selected = null, partLevels = {};
  const cutPlane = new THREE.Plane(new THREE.Vector3(DRIVER, 0, 0), 0);
  const nodes = [];       // component markers for parts without internals
  let nodeMesh = null;
  const live = { speed: 0, rpm: 0, load: 0, coolant: 180 };
  let prevSpeed = 0, accel = 0, pitch = 0, movingFor = 0, stillFor = 99, chase = false, idleFor = 0;
  const vbox = new THREE.Box3(), holderInv = new THREE.Matrix4(), tmpP = new THREE.Vector3();
  const CENTER = new THREE.Vector3(0, 0.9, 0);   // orbit pivot = middle of the vehicle on x, y and z

  // zone reticles
  const rets = {};
  Object.keys(ZONES).forEach(id => {
    const b = document.createElement('button');
    b.className = 'ret'; b.dataset.level = 'ok';
    b.innerHTML = '<span>' + ZONES[id].label + '</span>';
    b.addEventListener('click', () => opts.onZone(id));
    opts.reticles.appendChild(b);
    rets[id] = { el: b, v: new THREE.Vector3() };
  });
  /* COMPONENTS / ZONES positions were authored with the driver side as -x; the model frame has the driver at +x (DRIVER). */
  const toLocal = (p) => new THREE.Vector3(p[0] * -DRIVER * dims.x / 2, p[1] * dims.y, p[2] * dims.z / 2);

  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('model.glb', g => {
    const m = g.scene;
    let box = new THREE.Box3().setFromObject(m), s = box.getSize(new THREE.Vector3());
    if (s.y >= s.x && s.y >= s.z) m.rotation.x = -Math.PI / 2;
    else if (s.x >= s.y && s.x >= s.z) m.rotation.y = Math.PI / 2;
    const pivot = new THREE.Group(); pivot.add(m);
    box.setFromObject(pivot); s = box.getSize(new THREE.Vector3());
    pivot.scale.setScalar(LENGTH / s.z);
    box.setFromObject(pivot);
    const c = box.getCenter(new THREE.Vector3());
    pivot.position.set(-c.x, -box.min.y, -c.z);
    bodyRig = new THREE.Group(); wheelRig = new THREE.Group();
    holder.add(bodyRig, wheelRig);
    bodyRig.add(pivot);
    holder.updateMatrixWorld(true);
    const stockDims = box.getSize(new THREE.Vector3());
    const runningGear = [];
    m.traverse(o => {
      if (!o.isMesh) return;
      o.userData.body = true;
      if (/tire/i.test(o.material.name)) { tireMeshes.push(o); o.userData.part = 'tires'; }
      if (/^(tire|material|brakedisk)$/.test(o.material.name)) runningGear.push(o);   // tires, rims + axles, rotors
      bodyMeshes.push(o);
      origMat.set(o, o.material);
    });
    paint(m, paintU);                                   // before the wheels leave m, so the rims get painted too
    runningGear.forEach(o => wheelRig.attach(o));
    model = pivot;
    prepTires();
    applyTires();
    poseBody();
    holder.updateMatrixWorld(true);
    box.makeEmpty();
    [bodyRig, wheelRig].forEach(r => box.expandByObject(r));
    dims.set(stockDims.x, box.max.y, stockDims.z);
    vbox.set(new THREE.Vector3(-dims.x / 2, 0, -dims.z / 2), new THREE.Vector3(dims.x / 2, dims.y, dims.z / 2));
    CENTER.set(0, dims.y / 2, 0);
    controls.target.copy(CENTER);
    measureBody(stockDims);
    paintU.uBodyInv.value.copy(bodyRig.matrixWorld).invert();

    // wheel centres from the tire geometry, per quadrant
    const q = {}, v = new THREE.Vector3();
    tireMeshes.forEach(t => {
      const pa = t.geometry.attributes.position;
      for (let i = 0; i < pa.count; i += 3) {
        v.fromBufferAttribute(pa, i).applyMatrix4(t.matrixWorld);
        holder.worldToLocal(v);
        const k = (v.x > 0 ? 'L' : 'R') + (v.z > 0 ? 'F' : 'B');
        (q[k] = q[k] || new THREE.Box3()).expandByPoint(v);
      }
    });
    let W;
    if (q.LF && q.RB) {
      const cF = q.LF.getCenter(new THREE.Vector3()), cB = q.LB ? q.LB.getCenter(new THREE.Vector3()) : q.RB.getCenter(new THREE.Vector3());
      const sz = q.LF.getSize(new THREE.Vector3());
      W = { tx: Math.abs(cF.x) + sz.x * 0.1, wr: cF.y, zF: cF.z, zR: cB.z, len: dims.z, wid: dims.x, hgt: dims.y };
    } else {
      W = { tx: dims.x * 0.4, wr: 0.38, zF: dims.z * 0.29, zR: -dims.z * 0.29, len: dims.z, wid: dims.x, hgt: dims.y };
    }
    W.lift = LIFT;
    // hood line (highest paint over the engine bay) and lamp lens centres, measured from the model
    const lamps = { hL: new THREE.Box3(), hR: new THREE.Box3(), tL: new THREE.Box3(), tR: new THREE.Box3() };
    let hoodY = 0;
    bodyMeshes.forEach(o => {
      const nm = o.material.name || '';
      const paintM = /^carpaint/.test(nm), front = /clearglass|orangeglass/.test(nm), rear = /redglass/.test(nm);
      if (!paintM && !front && !rear) return;
      const pa = o.geometry.attributes.position, step = paintM ? 7 : 2;
      for (let i = 0; i < pa.count; i += step) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); holder.worldToLocal(v);
        if (paintM) { if (v.z > W.zF - 0.25 && v.z < W.zF + 0.55 && Math.abs(v.x) < 0.35) hoodY = Math.max(hoodY, v.y); }
        else if (front && v.z > W.zF + 0.35) lamps[v.x > 0 ? 'hL' : 'hR'].expandByPoint(v);
        else if (rear && v.z < W.zR - 0.2) lamps[v.x > 0 ? 'tL' : 'tR'].expandByPoint(v);
      }
    });
    W.hoodY = hoodY > W.wr ? hoodY : null;
    inner = buildInternals(W);
    holder.add(inner.group);
    tailLocal.copy(inner.tailpipe);

    // lights at the lamp positions
    [-1, 1].forEach(k => {
      const hb = lamps[k > 0 ? 'hL' : 'hR'];
      const hp = hb.isEmpty() ? new THREE.Vector3(k * dims.x * 0.33, dims.y * 0.48, dims.z / 2 - 0.05) : hb.getCenter(new THREE.Vector3()).setZ(hb.max.z - 0.01);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gTex, color: new THREE.Color('#fff1d6').multiplyScalar(1.15), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.position.copy(hp); sp.scale.setScalar(0.2); sp.visible = false; holder.add(sp); heads.push(sp);
      const L = new THREE.SpotLight(0xfff0d0, 0, 28, 0.78, 0.95, 1.2);
      L.position.copy(hp); L.target.position.set(k * 2.2, 0, dims.z / 2 + 9);
      holder.add(L, L.target); headSpots.push(L);
      const tp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gTex, color: new THREE.Color('#ff2a12').multiplyScalar(2.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      const tb = lamps[k > 0 ? 'tL' : 'tR'];
      if (tb.isEmpty()) tp.position.set(k * dims.x * 0.42, dims.y * 0.5, -dims.z / 2 + 0.05); else tp.position.copy(tb.getCenter(new THREE.Vector3())).setZ(tb.min.z + 0.01);
      tp.scale.setScalar(0.22); tp.visible = false; holder.add(tp); tails.push(tp);
    });
    holder.updateMatrixWorld(true);
    heads.concat(tails, headSpots, headSpots.map(L => L.target)).forEach(o => bodyRig.attach(o));
    if (VEHICLE.guard) buildGuard();
    if (campT) buildCamp();

    // soft light pool cast on the ground ahead (reads as flood, not orbs)
    const pc = document.createElement('canvas'); pc.width = 64; pc.height = 128;
    { const g2 = pc.getContext('2d'), gr = g2.createRadialGradient(32, 40, 2, 32, 64, 64); gr.addColorStop(0, 'rgba(255,240,208,1)'); gr.addColorStop(1, 'rgba(255,240,208,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 128); }
    pool = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 11), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pc), color: 0xfff0d0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.03, dims.z / 2 + 5.2); pool.visible = false;
    holder.add(pool);

    // markers + labels for components without internals geometry
    const covered = new Set(PARTS3D.map(p => p.cid).filter(Boolean));
    COMPONENTS.forEach(cp => { if (!covered.has(cp.id)) nodes.push({ cid: cp.id, name: cp.name, v: toLocal(cp.pos) }); });
    nodeMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.055), new THREE.MeshBasicMaterial({ toneMapped: false }), nodes.length);
    const mm = new THREE.Matrix4();
    nodes.forEach((n, i) => { mm.makeTranslation(n.v.x, n.v.y, n.v.z); nodeMesh.setMatrixAt(i, mm); nodeMesh.setColorAt(i, STATUS_COL.ok); });
    nodeMesh.visible = false; holder.add(nodeMesh);
    PARTS3D.forEach(p => {
      if (!inner.reg[p.id]) return;
      const b3 = new THREE.Box3(); inner.reg[p.id].forEach(o => b3.expandByObject(o));
      p.anchor = b3.getCenter(new THREE.Vector3()); holder.worldToLocal(p.anchor);
      p.label = labels.add({ text: p.name, prio: 3, id: p.id, anchor: holder.localToWorld(p.anchor.clone()) });
      wireLabel(p.label, { kind: 'part', id: p.id });
    });
    nodes.forEach(n => { n.label = labels.add({ text: n.name, prio: 4, id: n.cid, anchor: holder.localToWorld(n.v.clone()) }); wireLabel(n.label, { kind: 'comp', id: n.cid }); });

    Object.keys(rets).forEach(id => rets[id].v.copy(toLocal(ZONES[id].pos)));
    // three engine-bay check regions sit over the radiator, the coil rail and the battery
    const over = { cooling: 'radiator', engine: 'coil', electrical: 'battery' };
    Object.keys(over).forEach(z => {
      const a = P3[over[z]] && P3[over[z]].anchor;
      if (a && rets[z]) rets[z].v.set(a.x, (W.hoodY || a.y) + 0.03, a.z);
    });
    // spread them across the hood: grille edge, base of the windshield, driver-side corner
    if (W.hoodY) {
      rets.cooling.v.set(0, W.hoodY + 0.02, W.zF + 0.62);
      rets.engine.v.set(-DRIVER * 0.12, W.hoodY + 0.05, W.zF - 0.45);
      rets.electrical.v.set(DRIVER * (W.tx - 0.3), W.hoodY + 0.02, W.zF + 0.32);
    }
    applyFlip();
    applyLevels();
    opts.onReady && opts.onReady();
    bootSweep();
  }, undefined, () => opts.onReady && opts.onReady(true));

  /* ---- Tires, lift, load ------------------------------------------------------ */
  // Rescale the tire mesh per wheel about its own centre (diameter on y/z, width on x). The model's tire
  // measures 74 x 21 cm = stock 225/75R16; ratios come from the Settings sizes.
  function prepTires() {
    const t = tireMeshes[0];
    if (!t) return;
    t.updateMatrix();
    const g = t.geometry, src = g.attributes.position, n = src.count;
    const M = t.matrix.clone(), Minv = M.clone().invert();
    const H = new Float32Array(n * 3), Q = new Uint8Array(n), B = [0, 1, 2, 3].map(() => new THREE.Box3()), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src, i).applyMatrix4(M);
      H[i * 3] = v.x; H[i * 3 + 1] = v.y; H[i * 3 + 2] = v.z;
      const q = (v.x > 0 ? 1 : 0) + (v.z > 0 ? 2 : 0);
      Q[i] = q; B[q].expandByPoint(v);
    }
    const C = B.map(b => b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3()));
    const out = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    g.setAttribute('position', out);
    const r0 = B[3].isEmpty() ? 0.37 : B[3].getSize(v).y / 2;
    axF = C[3].z; axR = C[1].z; axY = C[3].y;
    tirePrep = { g, out, H, Q, C, Minv, r0, n };
  }
  function applyTires() {
    if (!tirePrep) return;
    const { g, out, H, Q, C, Minv, r0, n } = tirePrep, v = new THREE.Vector3(), a = out.array;
    for (let i = 0; i < n; i++) {
      const c = C[Q[i]];
      v.set(c.x + (H[i * 3] - c.x) * tireW, c.y + (H[i * 3 + 1] - c.y) * tireD, c.z + (H[i * 3 + 2] - c.z) * tireD).applyMatrix4(Minv);
      a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z;
    }
    out.needsUpdate = true;
    g.computeBoundingBox(); g.computeBoundingSphere();
    const lift = r0 * (tireD - 1), dl = lift - tireLift;   // bigger tires stand the whole truck taller
    tireLift = lift;
    wheelRig.position.y = lift;
    if (inner && dl) {
      inner.group.position.y += dl;
      PARTS3D.forEach(p => { if (p.anchor) p.anchor.y += dl; });
      applyFlip();
    }
    poseBody();
  }
  // Body: lifted, and pitched about the front axle by the load sag at the rear axle.
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  function poseBody() {
    if (!bodyRig) return;
    const sag = SAG_TOOLS + (SAG_CAMP - SAG_TOOLS) * campK;
    const th = -sag / Math.max(1, axF - axR);
    const P = new THREE.Vector3(0, axY, axF), R = P.clone().applyAxisAngle(X_AXIS, th);
    bodyRig.rotation.x = th;
    bodyRig.position.set(0, tireLift + LIFT, 0).add(P).sub(R);
  }

  /* ---- Measure the body in its own (stock) frame: beltline, hood, bumpers, roof bars ---- */
  function measureBody(sd) {
    const Binv = bodyRig.matrixWorld.clone().invert(), v = new THREE.Vector3();
    const glass = [], cut = new Array(N_CUT).fill(null);
    let gx = 0, ws = -9, roofY = 0, frontZ = -9, rearZ = 9;
    const fb = [], rb = [], hood = [], bars = [];
    const z0 = -sd.z / 2, z1 = sd.z / 2;
    bodyMeshes.forEach(o => {
      const nm = o.material.name || '';
      const isGlass = /windowglass|clearglass/.test(nm), isPaint = /^carpaint/.test(nm), isBumper = nm === 'carpaint_second', isBlack = nm === 'black';
      if (!isGlass && !isPaint && !isBlack) return;
      const pa = o.geometry.attributes.position, step = isGlass ? 1 : 3;
      for (let i = 0; i < pa.count; i += step) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).applyMatrix4(Binv);
        if (isGlass) { if (v.y > 1.0) { glass.push(v.x, v.y, v.z); gx = Math.max(gx, Math.abs(v.x)); if (Math.abs(v.x) < 0.35) ws = Math.max(ws, v.z); } }
        else if (isBlack) { if (Math.abs(v.x) < 0.2) bars.push(v.y, v.z); }
        else {
          if (Math.abs(v.x) < 0.4) roofY = Math.max(roofY, v.y);
          if (isBumper && v.z > z1 - 0.5) { fb.push(v.x, v.y, v.z); frontZ = Math.max(frontZ, v.z); }
          if (isBumper && v.z < z0 + 0.5) { rb.push(v.x, v.y, v.z); rearZ = Math.min(rearZ, v.z); }
          if (Math.abs(v.x) < 0.35 && v.y > HOOD_Y - 0.02 && v.z > 0.9) hood.push(v.y, v.z);
        }
      }
    });
    // beltline: the door skin ends ~2 cm above the bottom of the side glass (measured), liner goes right up to it
    for (let i = 0; i < glass.length; i += 3) {
      if (Math.abs(glass[i]) < gx * 0.75) continue;
      const b = Math.round((glass[i + 2] - z0) / (z1 - z0) * (N_CUT - 1));
      if (b >= 0 && b < N_CUT) cut[b] = cut[b] == null ? glass[i + 1] : Math.min(cut[b], glass[i + 1]);
    }
    const known = cut.map((c, i) => c == null ? -1 : i).filter(i => i >= 0);
    if (known.length) {
      for (let i = 0; i < N_CUT; i++) {
        if (cut[i] != null) continue;
        const lo = known.filter(k => k < i).pop(), hi = known.find(k => k > i);
        cut[i] = lo == null ? cut[hi] : hi == null ? cut[lo] : cut[lo] + (cut[hi] - cut[lo]) * (i - lo) / (hi - lo);
      }
      cut.forEach((c, i) => { paintU.uCut.value[i] = c + 0.025; });
      paintU.uZ.value.set(z0, z1);
      paintU.uWs.value = ws > -9 ? ws : 9;
    }
    // front bumper face, hood nose, rear bumper, roof bars
    const rng = (a, k, f) => { let lo = 9, hi = -9; for (let i = 0; i < a.length; i += k) if (f(i)) { lo = Math.min(lo, a[i + 1]); hi = Math.max(hi, a[i + 1]); } return [lo, hi]; };
    const fFace = rng(fb, 3, i => fb[i + 2] > frontZ - 0.12);
    let fW = 0; for (let i = 0; i < fb.length; i += 3) if (fb[i + 2] > frontZ - 0.12) fW = Math.max(fW, Math.abs(fb[i]));
    const rFace = rng(rb, 3, () => true);
    let hz = -9; for (let i = 0; i < hood.length; i += 2) hz = Math.max(hz, hood[i + 1]);
    let hy = 0; for (let i = 0; i < hood.length; i += 2) if (hood[i + 1] > hz - 0.08) hy = Math.max(hy, hood[i]);
    const bz = []; let barTop = 0;
    for (let i = 0; i < bars.length; i += 2) if (bars[i] > roofY + 0.005 && bars[i] < roofY + 0.15) { bz.push(bars[i + 1]); barTop = Math.max(barTop, bars[i]); }
    let barZ = null;
    if (bz.length > 20) {
      const mid = bz.reduce((a, b) => a + b, 0) / bz.length, A = bz.filter(z => z < mid), Bz = bz.filter(z => z >= mid);
      barZ = [A.reduce((a, b) => a + b, 0) / A.length, Bz.reduce((a, b) => a + b, 0) / Bz.length];
    }
    fit = { frontZ, fLo: fFace[0], fHi: fFace[1], fW: Math.min(fW, 0.86), hoodZ: hz, hoodY: hy, rearZ, rLo: rFace[0], roofY, barTop, barZ };
  }

  /* ---- Tube brush guard + centred LED (setup option) --------------------------------- */
  const satin = new THREE.MeshStandardMaterial({ color: 0x1b1c1c, metalness: 0.55, roughness: 0.5 });
  function adopt(group) {
    group.traverse(o => {
      if (!o.isMesh) return;
      bodyMeshes.push(o); origMat.set(o, o.material);
      if (mode === 'xray') { o.material = holo; o.renderOrder = 2; }
      else if (mode === 'cut') { o.material.clippingPlanes = [cutPlane]; o.material.needsUpdate = true; }
    });
  }
  function tubeBetween(a, b, r, mat) {
    const d = new THREE.Vector3().subVectors(b, a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 12), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  function buildGuard() {
    if (!fit || fit.frontZ < 0) return;
    const g = new THREE.Group(), r = 0.026, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const yL = (fit.fLo + fit.fHi) / 2 - 0.02, zL = fit.frontZ + 0.06;
    const yT = Math.max(fit.hoodY + 0.04, yL + 0.3), zT = Math.max(fit.hoodZ + 0.07, zL - 0.08);
    const xU = 0.36, xS = Math.max(0.5, fit.fW * 0.92), c = 0.07;
    // hoop: two uprights and the top bar, bent corners
    const path = new THREE.CurvePath();
    path.add(new THREE.LineCurve3(V(-xU, yL, zL), V(-xU, yT - c, zT)));
    path.add(new THREE.QuadraticBezierCurve3(V(-xU, yT - c, zT), V(-xU, yT, zT), V(-xU + c, yT, zT)));
    path.add(new THREE.LineCurve3(V(-xU + c, yT, zT), V(xU - c, yT, zT)));
    path.add(new THREE.QuadraticBezierCurve3(V(xU - c, yT, zT), V(xU, yT, zT), V(xU, yT - c, zT)));
    path.add(new THREE.LineCurve3(V(xU, yT - c, zT), V(xU, yL, zL)));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 96, r, 12), satin));
    // lower tube across the bumper face, brackets back to the bumper, tow hooks at the ends
    const low = tubeBetween(V(-xS, yL, zL), V(xS, yL, zL), r, satin); g.add(low);
    [-1, 1].forEach(k => {
      g.add(tubeBetween(V(k * xS * 0.72, yL, zL), V(k * xS * 0.72, yL, fit.frontZ - 0.04), r * 0.8, satin));
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 8, 18, Math.PI * 1.3), satin);
      hook.position.set(k * (xS - 0.02), yL - 0.04, zL + 0.02); hook.rotation.set(0, Math.PI / 2, -Math.PI / 2);
      g.add(hook);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), satin); cap.position.set(k * xS, yL, zL); g.add(cap);
    });
    // small off-road LED, centred, sitting on the lower tube
    const lw = 0.2, lh = 0.065, ld = 0.05, ly = yL + r + lh / 2 - 0.004;
    const house = new THREE.Mesh(new THREE.BoxGeometry(lw, lh, ld), satin); house.position.set(0, ly, zL); g.add(house);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(lw - 0.022, lh - 0.018), new THREE.MeshBasicMaterial({ color: 0x9aa3a8, toneMapped: false }));
    face.position.set(0, ly, zL + ld / 2 + 0.001); g.add(face);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: gTex, color: new THREE.Color('#eef6ff').multiplyScalar(1.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    glow.position.set(0, ly, zL + ld / 2 + 0.02); glow.scale.set(0.34, 0.16, 1); glow.visible = false; g.add(glow);
    led = { mat: face.material, glow };
    bodyRig.add(g);
    adopt(g);
  }

  /* ---- Camp mode: kayak on the roof bars, bike on a hitch rack ------------------- */
  function kayakGeo(len, wid, hgt) {
    const pts = [];
    for (let i = 0; i <= 48; i++) { const t = i / 48, r = wid / 2 * Math.pow(Math.max(0, 1 - Math.pow(2 * t - 1, 2)), 0.62); pts.push(new THREE.Vector2(Math.max(r, 0.003), (t - 0.5) * len)); }
    const g = new THREE.LatheGeometry(pts, 32);
    g.rotateX(Math.PI / 2); g.scale(1, hgt / wid, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getZ(i) / (len / 2); p.setY(i, p.getY(i) + u * u * u * u * 0.09); }   // rocker: ends turn up
    g.computeVertexNormals();
    return g;
  }
  function buildCamp() {
    if (camp || !fit || !bodyRig) return;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const blk = new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0.2, roughness: 0.7 });
    const root = new THREE.Group();
    // roof: use the model's crossbars, or add two if it has none
    const kay = new THREE.Group();
    let barZ = fit.barZ, top = fit.barTop;
    if (!barZ) {
      const mid = -0.55; barZ = [mid - 0.55, mid + 0.55]; top = fit.roofY + 0.09;
      barZ.forEach(z => kay.add(tubeBetween(V(-0.62, top - 0.015, z), V(0.62, top - 0.015, z), 0.015, blk)));
    }
    const KL = 3.0, KW = 0.72, KH = 0.34, kz = (barZ[0] + barZ[1]) / 2 + 0.2;
    const hull = new THREE.Mesh(kayakGeo(KL, KW, KH), new THREE.MeshStandardMaterial({ color: 0x2a6fd6, roughness: 0.38, metalness: 0 }));
    hull.position.set(0, top + KH / 2 + 0.004, kz); kay.add(hull);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.022, 8, 28), new THREE.MeshStandardMaterial({ color: 0x1d4f9c, roughness: 0.5 }));
    rim.rotation.x = Math.PI / 2; rim.scale.set(1, 1.75, 1); rim.position.set(0, top + KH - 0.004, kz - 0.12); kay.add(rim);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.205, 28), new THREE.MeshBasicMaterial({ color: 0x0a0b0c }));
    hole.rotation.x = -Math.PI / 2; hole.scale.set(1, 1.75, 1); hole.position.set(0, top + KH - 0.01, kz - 0.12); kay.add(hole);
    const strap = new THREE.MeshStandardMaterial({ color: 0xff6a13, roughness: 0.6 });
    barZ.forEach(z => {
      const t = (z - kz) / KL + 0.5, r = KW / 2 * Math.pow(Math.max(0.05, 1 - Math.pow(2 * t - 1, 2)), 0.62) + 0.008;
      const s = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 4, 40), strap);
      s.scale.set(1, KH / KW, 1); s.position.set(0, top + KH / 2 + 0.004, z); kay.add(s);
    });
    root.add(kay);
    // hitch rack: receiver under the rear bumper, mast, two arms; the bike hangs across the back
    const rack = new THREE.Group();
    const hy = Math.max(0.4, fit.rLo - 0.03), hz = fit.rearZ;
    rack.position.set(0, hy, hz);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.42), blk); bar.position.set(0, 0, -0.06); rack.add(bar);
    rack.add(tubeBetween(V(0, 0, -0.24), V(0, 0.72, -0.34), 0.024, blk));
    [-0.12, 0.12].forEach(x => rack.add(tubeBetween(V(x, 0.68, -0.34), V(x, 0.74, -0.72), 0.016, blk)));
    rack.add(tubeBetween(V(-0.13, 0.68, -0.34), V(0.13, 0.68, -0.34), 0.018, blk));
    const bike = buildBike();
    bike.position.set(-0.1, 0.74 - 0.52, -0.56);
    rack.add(bike);
    root.add(rack);
    root.visible = false;
    bodyRig.add(root);
    adopt(root);
    camp = { root, kay, rack, kayY: 0 };
  }
  function buildBike() {
    const b = new THREE.Group(), V = (x, y, z) => new THREE.Vector3(x, y, z);
    const frame = new THREE.MeshStandardMaterial({ color: 0x3a3f44, metalness: 0.5, roughness: 0.45 });
    const rub = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
    const alloy = new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.7, roughness: 0.35 });
    const RA = V(-0.52, 0, 0), FA = V(0.52, 0, 0), BB = V(-0.08, -0.04, 0), ST = V(-0.22, 0.48, 0), HT = V(0.38, 0.52, 0), HB = V(0.42, 0.38, 0);
    const T = (a, c, r = 0.017, m = frame) => b.add(tubeBetween(a, c, r, m));
    T(BB, ST); T(V(-0.2, 0.46, 0), HT); T(BB, HB, 0.02); T(HB, HT, 0.022);
    [-0.045, 0.045].forEach(z => { T(V(BB.x, BB.y, z), V(RA.x, RA.y, z), 0.011); T(V(-0.21, 0.44, z * 0.6), V(RA.x, RA.y, z), 0.01); T(V(HB.x, HB.y, z * 0.5), V(FA.x, FA.y, z), 0.012); });
    T(ST, V(-0.26, 0.62, 0), 0.013, alloy);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.12), rub); seat.position.set(-0.27, 0.645, 0); b.add(seat);
    T(HT, V(0.36, 0.62, 0), 0.014, alloy);
    b.add(tubeBetween(V(0.35, 0.625, -0.31), V(0.35, 0.625, 0.31), 0.012, alloy));
    [RA, FA].forEach(c => {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.028, 8, 40), rub); tire.position.copy(c); b.add(tire);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.008, 6, 40), alloy); rim.position.copy(c); b.add(rim);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 10), alloy); hub.rotation.x = Math.PI / 2; hub.position.copy(c); b.add(hub);
      const sp = [];
      for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, z = i % 2 ? 0.04 : -0.04; sp.push(c.x, c.y, z, c.x + Math.cos(a) * 0.285, c.y + Math.sin(a) * 0.285, 0); }
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      b.add(new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0x8a8d90 })));
    });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.008, 24), alloy); ring.rotation.x = Math.PI / 2; ring.position.set(BB.x, BB.y, 0.06); b.add(ring);
    T(V(BB.x, BB.y, 0.07), V(BB.x + 0.08, BB.y - 0.15, 0.07), 0.01, alloy);
    return b;
  }

  function applyFlip() {
    holder.rotation.y = flipped ? Math.PI : 0;
    holder.updateMatrixWorld(true);
    PARTS3D.forEach(p => { if (p.label) p.label.anchor = holder.localToWorld(p.anchor.clone()); });
    nodes.forEach(n => { if (n.label) n.label.anchor = holder.localToWorld(n.v.clone()); });
  }

  function bootSweep() { env.sweep(0); }

  /* ---- Modes ---------------------------------------------------------------- */
  function setMode(m) {
    mode = m;
    document.body.classList.toggle('xray', m !== 'normal');
    bodyMeshes.forEach(o => {
      const orig = origMat.get(o);
      if (m === 'xray') { o.material = holo; o.renderOrder = 2; }
      else {
        o.material = orig;
        orig.clippingPlanes = m === 'cut' ? [cutPlane] : null;
        orig.clipShadows = true;
        orig.needsUpdate = true;
      }
    });
    if (nodeMesh) nodeMesh.visible = m !== 'normal';
    env.setHud(m === 'normal' ? 1 : 1.6);
    if (m === 'cut') setCut(cutX);   // views switch in place; the camera stays where the user put it
    if (m !== 'normal') hu.uSweep.value = dims.z / 2 + 0.5;
  }
  function setCut(v) {
    cutX = v;
    const wX = flipped ? -1 : 1;
    cutPlane.normal.set(DRIVER * wX, 0, 0);
    cutPlane.constant = v * dims.x / 2;
  }
  function fly(p, t) { flight.fly(p, t, { dur: 0.9 }); }

  /* ---- Levels / selection -------------------------------------------------- */
  function applyLevels() {
    if (!inner) return;
    PARTS3D.forEach(p => {
      const lv = partLevels[p.id] || 'ok';
      const lm = inner.lineMats[p.id];
      if (lm) lm.color.copy(selected === p.id ? new THREE.Color('#ffb000').multiplyScalar(3) : (STATUS_COL[lv] || STATUS_COL.ok));
      if (p.label) { p.label.prio = lv === 'bad' ? 0 : lv === 'warn' ? 1 : selected === p.id ? -1 : 3; p.label.el.dataset.level = lv; }
    });
    if (nodeMesh) {
      nodes.forEach((n, i) => {
        const lv = partLevels['c:' + n.cid] || 'ok';
        nodeMesh.setColorAt(i, selected === 'c:' + n.cid ? new THREE.Color('#ffb000').multiplyScalar(3) : STATUS_COL[lv] || STATUS_COL.ok);
        if (n.label) { n.label.prio = lv === 'bad' ? 0 : lv === 'warn' ? 1 : 4; n.label.el.dataset.level = lv; }
      });
      nodeMesh.instanceColor.needsUpdate = true;
    }
  }

  /* ---- Picking ------------------------------------------------------------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), cv = renderer.domElement;
  let down = null;
  cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, performance.now()]; idleFor = 0; chase = false; });
  cv.addEventListener('pointerup', e => {
    if (!down) return;
    const dx = e.clientX - down[0], dy = e.clientY - down[1], dt = performance.now() - down[2];
    down = null;
    if (dx * dx + dy * dy > 64 || dt > 400) return;
    ndc.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // X-ray / Cut: the schematic internals and markers are pickable (a few thousand triangles)
    if (mode !== 'normal') {
      const targets = [];
      if (inner) targets.push(inner.group);
      if (nodeMesh && nodeMesh.visible) targets.push(nodeMesh);
      const h = ray.intersectObjects(targets, true).filter(x => !x.object.isLineSegments)[0];
      if (h) {
        if (h.object === nodeMesh) return opts.onPick({ kind: 'comp', id: nodes[h.instanceId].cid });
        let o = h.object;
        while (o && !o.userData.part) o = o.parent;
        if (o) return opts.onPick({ kind: 'part', id: o.userData.part });
      }
    }
    // Body: resolve the tap against the vehicle's local bounding box instead of raycasting
    // the ~1M-triangle model (that stalled a frame and made the camera move stutter).
    if (!model) return opts.onPick(null);
    const lr = ray.ray.clone().applyMatrix4(holderInv.copy(holder.matrixWorld).invert());
    const p = lr.intersectBox(vbox, tmpP);
    if (!p) return opts.onPick(null);
    opts.onPick({ kind: 'spot', n: [p.x / (dims.x / 2) * -DRIVER, p.y / dims.y, p.z / (dims.z / 2)] });
  });

  /* ---- Frame loop ---------------------------------------------------------- */
  const tmp = new THREE.Vector3(), clock = new THREE.Timer();
  let t = 0, lightsK = 0, scanSeen = -9, spin = false;
  function onResize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = innerWidth < innerHeight ? 52 : 36;
    camera.updateProjectionMatrix();
    post.setSize();
  }
  addEventListener('resize', onResize);
  onResize();

  function spawnExhaust(n, cold) {
    for (let k = 0; k < n; k++) {
      const P = exP.find(q => q.life <= 0);
      if (!P) return;
      P.p.copy(tailLocal); holder.localToWorld(P.p);
      P.v.set((Math.random() - 0.5) * 0.25, 0.25 + Math.random() * 0.25, -0.9 - Math.random() * 0.6 - live.speed * 0.02);
      P.v.applyAxisAngle(new THREE.Vector3(0, 1, 0), holder.rotation.y);
      P.max = P.life = cold ? 2.4 : 1.3;
      P.s = cold ? 1.6 : 0.8;
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    clock.update();
    const raw = clock.getDelta(), dt = Math.min(raw, 0.05);
    t += dt;
    quality.frame(raw);
    const mph = live.speed || 0, mps = mph * 0.447;
    env.update(dt, t, mps);
    hu.uTime.value = t;

    // driving dynamics
    const a = (mph - prevSpeed) * 0.447 / Math.max(dt, 1e-3); prevSpeed = mph;
    accel += (THREE.MathUtils.clamp(a, -6, 6) - accel) * Math.min(1, dt * 2);
    pitch += (THREE.MathUtils.clamp(-accel * 0.008, -0.035, 0.035) - pitch) * Math.min(1, dt * 3);
    holder.rotation.x = reduced ? 0 : pitch;
    const running = (live.rpm || 0) > 350;
    holder.position.y = running && !reduced ? Math.sin(t * (live.rpm / 60) * Math.PI) * 0.0016 + Math.sin(t * 7.3) * 0.0006 : 0;

    // camera: chase when driving, slow orbit when parked and untouched
    movingFor = mph > 8 ? movingFor + dt : 0; stillFor = mph < 1 ? stillFor + dt : 0; idleFor += dt;
    // chase only when the user has left the camera alone for 20 s and no part is open
    if (!chase && movingFor > 3 && mode === 'normal' && idleFor > 20 && !selected) { chase = true; fly(new THREE.Vector3(flipped ? 0.8 : -0.8, 2.6, flipped ? 9 : -9), CENTER); }
    if (chase && stillFor > 6) chase = false;
    controls.autoRotate = spin && !chase && idleFor > 10 && mode === 'normal' && !reduced;
    if (!flight.update(dt)) controls.update();

    // lights: on at night, in fog, heavy rain or storm; brake lights on hard decel
    const want = Math.max(env.info.night, env.info.fog * 0.8, env.info.storm ? 1 : 0, env.info.rain * 0.8) > 0.4 ? 1 : 0;
    lightsK += (want - lightsK) * Math.min(1, dt * 3);
    heads.forEach(s => { s.visible = lightsK > 0.02; s.material.opacity = lightsK * 0.7; });
    headSpots.forEach(L => { L.intensity = lightsK * 18; });
    if (pool) { pool.visible = lightsK > 0.02; pool.material.opacity = lightsK * 0.22; }
    const brake = accel < -1.2 ? 1 : 0;
    tails.forEach(s => { s.visible = lightsK > 0.02 || brake; s.material.opacity = Math.max(lightsK * 0.6, brake); s.scale.setScalar(0.3 + brake * 0.12); });
    if (led) { led.mat.color.setScalar(0.42 + lightsK * 2.2); led.glow.visible = lightsK > 0.02; led.glow.material.opacity = lightsK * 0.75; }

    // camp mode: gear settles in, rear rises as the tools come out
    if (Math.abs(campT - campK) > 1e-4) {
      campK = reduced ? campT : campK + (campT - campK) * Math.min(1, dt * 2.5);
      if (Math.abs(campT - campK) < 1e-3) campK = campT;
      poseBody();
    }
    if (camp) {
      const e = 1 - campK;
      camp.root.visible = campK > 0.01;
      camp.kay.position.y = e * e * 0.6;
      camp.rack.scale.setScalar(Math.max(0.001, Math.min(1, campK * 1.15)));
    }

    // exhaust
    if (running && model) {
      exAcc += dt * (2.5 + live.rpm / 700 + (live.load || 0) / 25);
      const cold = (live.coolant || 200) < 150 || env.weather.temp < 40;
      while (exAcc > 1) { spawnExhaust(1, cold); exAcc -= 1; }
    }
    let alive = 0;
    exP.forEach((P, i) => {
      if (P.life > 0) {
        alive++;
        P.life -= dt; P.p.addScaledVector(P.v, dt); P.v.y += dt * 0.1;
        const k = P.life / P.max;
        exPos[i * 3] = P.p.x; exPos[i * 3 + 1] = P.p.y; exPos[i * 3 + 2] = P.p.z;
        exA[i] = Math.max(0, k) * (1 - k) * 4; exS[i] = P.s * (1.6 - k);
      } else exA[i] = 0;
    });
    if (alive || exAlive) exGeo.attributes.position.needsUpdate = exGeo.attributes.aA.needsUpdate = exGeo.attributes.aS.needsUpdate = true;
    exAlive = alive;

    // x-ray reveal sweep
    if (mode === 'xray' && hu.uSweep.value > -dims.z / 2 - 1) hu.uSweep.value -= dt * 0.9;   // one slow reveal pass

    post.render(dt, t);
    if (mode !== 'normal') scanSeen = t;
    if (t - scanSeen < 1.2) labels.update(dt, { mapOn: mode === 'normal' ? 0 : 1, pin: selected ? [selected, selected.replace(/^c:/, '')] : [] });

    holder.updateMatrixWorld();
    if (bodyRig) paintU.uBodyInv.value.copy(bodyRig.matrixWorld).invert();
    const W = innerWidth, H = innerHeight;
    Object.keys(rets).forEach(id => {
      tmp.copy(rets[id].v).applyMatrix4(holder.matrixWorld).project(camera);
      const el = rets[id].el;
      el.style.translate = ((tmp.x + 1) / 2 * W).toFixed(1) + 'px ' + ((1 - tmp.y) / 2 * H).toFixed(1) + 'px';  // translate, so the pulse (scale) never scales the position
      el.hidden = tmp.z > 1 || mode !== 'normal';
    });
    opts.onFrame && opts.onFrame();
  }
  requestAnimationFrame(frame);

  function screenOf(key) {
    if (!model || !key) return null;
    let v = null;
    if (key.kind === 'part' && P3[key.id] && P3[key.id].anchor) v = P3[key.id].anchor.clone();
    else if (key.kind === 'comp') { const n = nodes.find(x => x.cid === key.id); const c = COMPONENTS.find(x => x.id === key.id); v = n ? n.v.clone() : c ? toLocal(c.pos) : null; }
    else if (key.kind === 'spot') v = toLocal(key.n);
    if (!v) return null;
    v.applyMatrix4(holder.matrixWorld).project(camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, vis: v.z < 1 };
  }

  return {
    env, quality, TIERS,
    get mode() { return mode; },
    setMode, setCut,
    setLive(l) { Object.assign(live, l); },
    setLevels(levels) { Object.keys(rets).forEach(id => { rets[id].el.dataset.level = levels[id] || 'ok'; }); },
    setAutoRotate(v) { spin = !!v; },
    setTires(d, w) { tireD = d > 0.8 && d < 1.3 ? d : 1; tireW = w > 0.7 && w < 1.5 ? w : 1; if (tirePrep) applyTires(); },
    setCamp(on) { campT = on ? 1 : 0; if (on && fit) buildCamp(); },
    setLabels(v) { labelsOn = !!v; labels.list.forEach(L => { L.el.classList.remove('open'); remeasure(L); }); },
    setPartLevels(map) { partLevels = map; applyLevels(); },
    select(key) {
      selected = key ? (key.kind === 'comp' ? 'c:' + key.id : key.id) : null;
      applyLevels();
      if (!key || !model) return;
      let v = null;
      if (key.kind === 'part' && P3[key.id]) v = P3[key.id].anchor;
      else if (key.kind === 'comp') { const c = COMPONENTS.find(x => x.id === key.id); v = c && toLocal(c.pos); }
      if (!v) return;
      const w = holder.localToWorld(v.clone());
      // swing around the vehicle centre to the side the part is on; the pivot never leaves the centre
      const out = new THREE.Vector3(w.x, 0, w.z); if (out.lengthSq() < 0.05) out.set(0, 0, 1);
      out.normalize();
      const cur = camera.position.clone().sub(CENTER); cur.y = 0;
      if (cur.lengthSq() < 0.01) cur.copy(out);
      cur.normalize();
      const dir = cur.multiplyScalar(0.35).add(out.multiplyScalar(0.65)).normalize();
      const D = THREE.MathUtils.clamp(camera.position.distanceTo(CENTER), 6, 9), rise = THREE.MathUtils.clamp(w.y + 1.4, 1.8, 3.4);
      const horiz = Math.sqrt(Math.max(1, D * D - (rise - CENTER.y) * (rise - CENTER.y)));
      fly(new THREE.Vector3(CENTER.x + dir.x * horiz, rise, CENTER.z + dir.z * horiz), CENTER);
      idleFor = 0;
    },
    screenOf,
    home() { fly(new THREE.Vector3(7.2, 2.8, 7.4), CENTER); idleFor = 0; },
    setFlipped(f) { flipped = !!f; if (model) applyFlip(); setCut(cutX); },
  };
}

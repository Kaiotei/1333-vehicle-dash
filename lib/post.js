// Post-processing for the 3D worlds, built per quality tier:
//   high   - MSAA x4 -> bloom -> lens (tilt-shift miniature, or BokehPass depth of field) -> finish -> output
//   medium - MSAA x2 -> half-resolution bloom -> finish -> output
//   low    - no composer: the renderer draws straight to the screen
// "finish" is a soft tinted vignette plus a whisper of film grain. Tone mapping and sRGB
// conversion happen once, in OutputPass, so HDR glow survives until the end.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 },
    uTint: { value: new THREE.Color(1, 1, 1) }, uVignette: { value: 0.3 }, uGrain: { value: 0.025 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain; uniform vec3 uTint; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float v = smoothstep(0.92, 0.3, length((vUv - 0.5) * vec2(1.0, 0.86)));
      c.rgb *= mix(uTint, vec3(1.0), mix(1.0 - uVignette, 1.0, v));
      c.rgb += (h(vUv * 917.0 + fract(uTime) * 61.0) - 0.5) * uGrain * (0.2 + c.rgb);
      gl_FragColor = c;
    }`,
};

// opts: { bloom: { strength, radius, threshold }, lens: 'tiltshift' | 'bokeh' | 'none', tilt: blur px,
//         aperture, maxblur (bokeh), depthHide: [objects left out of the depth-of-field depth pass],
//         tint: colour at the vignette edge, vignette: 0..1, grain }
export function createPost(renderer, scene, camera, opts) {
  let composer = null, passes = [], tiltH = null, tiltV = null, finish = null, bloom = null, bokeh = null;
  let focusY = 0.5, focusD = 30;

  function dispose() {
    passes.forEach(p => p.dispose && p.dispose());
    if (composer) composer.dispose();
    composer = null; passes = []; tiltH = tiltV = finish = bloom = bokeh = null;
  }

  function build(tier) {
    dispose();
    if (!tier.bloom) return;
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: tier.bloom >= 1 ? 4 : 2 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(renderer.getPixelRatio());

    passes.push(new RenderPass(scene, camera));
    const b = opts.bloom;
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), b.strength, b.radius, b.threshold);
    if (tier.bloom < 1) {               // medium: bloom at half resolution
      const set = bloom.setSize.bind(bloom);
      bloom.setSize = (w, h) => set(Math.max(2, w * 0.5), Math.max(2, h * 0.5));
    }
    passes.push(bloom);
    if (tier.lens && opts.lens === 'tiltshift') {
      tiltH = new ShaderPass(HorizontalTiltShiftShader);
      tiltV = new ShaderPass(VerticalTiltShiftShader);
      passes.push(tiltH, tiltV);
    }
    if (tier.lens && opts.lens === 'bokeh') {
      bokeh = new BokehPass(scene, camera, { focus: focusD, aperture: opts.aperture ?? 0.00008, maxblur: opts.maxblur ?? 0.005 });
      // glows, mist and particles stay out of the depth pass, so they never set the focus plane
      const hide = opts.depthHide || [];
      const run = bokeh.render.bind(bokeh);
      bokeh.render = (...a) => {
        const was = hide.filter(o => o.visible);
        was.forEach(o => { o.visible = false; });
        run(...a);
        was.forEach(o => { o.visible = true; });
      };
      passes.push(bokeh);
    }
    finish = new ShaderPass(FinishShader);
    finish.uniforms.uTint.value.set(opts.tint || '#ffffff');
    finish.uniforms.uVignette.value = opts.vignette ?? 0.3;
    finish.uniforms.uGrain.value = opts.grain ?? 0.025;
    passes.push(finish, new OutputPass());
    passes.forEach(p => composer.addPass(p));
    setSize();
  }

  function setSize() {
    if (!composer) return;
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(innerWidth, innerHeight);
    if (tiltH) {
      const k = opts.tilt || 4;
      tiltH.uniforms.h.value = k / innerWidth;
      tiltV.uniforms.v.value = k / innerHeight;
    }
  }

  return {
    build, setSize,
    get active() { return !!composer; },
    // y of the sharp band, 0 (bottom) .. 1 (top) of the screen
    setFocus(y) { focusY = THREE.MathUtils.clamp(y, 0.3, 0.7); },
    // distance from the camera to what should be sharp (depth of field)
    setFocusDistance(d) { focusD = d; },
    render(dt, t) {
      if (!composer) { renderer.render(scene, camera); return; }
      if (tiltH) {
        tiltH.uniforms.r.value += (focusY - tiltH.uniforms.r.value) * Math.min(1, dt * 4);
        tiltV.uniforms.r.value = tiltH.uniforms.r.value;
      }
      if (bokeh) bokeh.uniforms.focus.value += (focusD - bokeh.uniforms.focus.value) * Math.min(1, dt * 5);
      finish.uniforms.uTime.value = t;
      composer.render(dt);
    },
  };
}

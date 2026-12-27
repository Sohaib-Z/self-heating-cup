/* cup.js: draws the cup from the project's own CAD model.

   Units are millimetres. z points up and the front of the cup (the pull tab) faces -y, as in the CAD file.
   page.js calls draw(s) every frame with one plain object of numbers: where the cup sits on the screen,
   how it is turned, how far the tab is pulled, how hot it is and so on. Nothing in here knows about scrolling. */

window.makeCup = async function (canvas) {
  'use strict';
  const T = THREE, TALL = 180.5, FOV = 16;

  /* ---------- 1. the model: undo the packing done by tools/export_model.py ---------- */
  async function unpack(model) {
    const bytes = Uint8Array.from(atob(model.data), c => c.charCodeAt(0));
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const out = {};
    for (const p of model.parts) {
      const n = p.verts, m = p.tris * 3;
      let at = p.at;
      const take = (Type, count) => { const a = new Type(buf.slice(at, at + count * Type.BYTES_PER_ELEMENT)); at += count * Type.BYTES_PER_ELEMENT; return a; };
      const dp = take(Int16Array, n * 3), di = take(Int16Array, m), dn = take(Int8Array, n * 3), sh = take(Uint8Array, n), ci = take(Uint8Array, n);
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = new Uint16Array(m);
      for (let a = 0; a < 3; a++) for (let i = 0, v = 0, w = 0; i < n; i++) {          // every number was stored as the step from the one before
        v = (v + dp[a * n + i]) << 16 >> 16; w = (w + dn[a * n + i]) << 24 >> 24;
        pos[i * 3 + a] = v / model.scale; nor[i * 3 + a] = w / 127;
      }
      for (let i = 0, v = 0; i < m; i++) idx[i] = v = (v + di[i]) & 65535;
      const pal = p.colors.map(c => new T.Color(c));
      for (let i = 0; i < n; i++) pal[ci[i]].toArray(col, i * 3);
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(nor, 3));
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      g.setAttribute('ao', new T.BufferAttribute(Float32Array.from(sh, x => x / 63), 1));
      g.setIndex(new T.BufferAttribute(idx, 1));
      out[p.name] = g;
    }
    return out;
  }
  const plain = (g, hex) => {                                                          // gives a simple shape the same extra fields as the CAD parts
    const n = g.attributes.position.count, c = new T.Color(hex), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setAttribute('ao', new T.BufferAttribute(new Float32Array(n).fill(1), 1));
    return g;
  };

  /* ---------- 2. renderer, camera, studio light ---------- */
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0, 0);
  const geo = await unpack(window.CUP_MODEL);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(FOV, 1, 10, 5000);
  const tilt = new T.Group(), spin = new T.Group(), cad = new T.Group();
  cad.rotation.x = -Math.PI / 2;                                                       // CAD z-up to screen y-up
  scene.add(tilt); tilt.add(spin); spin.add(cad);

  scene.environment = (() => {
    const s = new T.Scene();
    const box = (level, w, h, d, x, y, z) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(level, level, level) }));
      m.position.set(x, y, z); s.add(m);
    };
    const room = new T.Mesh(new T.BoxGeometry(40, 40, 40), new T.MeshBasicMaterial({ color: new T.Color(.33, .33, .36), side: T.BackSide }));
    s.add(room);
    box(3.4, 18, .3, 12, -3, 18, 4);        // overhead panel
    box(4.6, .3, 26, 7, -18, 3, 7);         // tall panel on the left
    box(1.7, .3, 26, 4, 18, 3, 9);          // thin panel on the right
    box(.8, 16, 10, .3, 4, 6, 19);          // soft fill behind the camera
    box(1.5, 16, .3, 12, 0, -18, 8);        // a little bounce from the floor, for the underside
    return new T.PMREMGenerator(renderer).fromScene(s, .02).texture;
  })();
  const key = new T.DirectionalLight('#fff', 1.05); key.position.set(-1.6, 1, 1); scene.add(key);
  const rims = [[-1.2, .15, -.7], [1.2, .15, -.7]].map(p => { const l = new T.DirectionalLight('#fff', 1); l.position.set(...p); scene.add(l); return l; });

  /* ---------- 3. materials: normal colour, soft shadow, glow and the thermal-camera view in one shader ---------- */
  const U = { uTd: { value: 20 }, uTh: { value: 20 }, uTs: { value: 20 }, uFront: { value: 0 }, uPuff: { value: 0 }, uTherm: { value: 0 }, uScan: { value: 0 },
    uGlow: { value: 0 }, uEmber: { value: 0 }, uTime: { value: 0 } };
  const KIND = { pouch: 0, tub: 1, body: 2, wall: 3, drink: 4, sleeve: 5, lid: 6, base: 7, strip: 8, tab: 8, flap: 8, film: 8, water: 9 };
  const NOISE = `
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }`;
  const HEAT = `
    // thermal camera colours: 16 C is deep blue, about 106 C is nearly white
    vec3 heatColor(float t){
      float x = clamp((t - 16.) / 90., 0., 1.) * 7.; vec3 c[8];
      c[0] = vec3(.07,.05,.36); c[1] = vec3(.19,.13,.74); c[2] = vec3(.50,.12,.78); c[3] = vec3(.85,.13,.50);
      c[4] = vec3(1.,.31,.16);  c[5] = vec3(1.,.57,.10);  c[6] = vec3(1.,.83,.25);  c[7] = vec3(1.,.985,.88);
      vec3 o = c[0]; for (int i = 0; i < 7; i++) o = mix(o, c[i+1], clamp(x - float(i), 0., 1.)); return o; }`;
  const HEAD = `
    varying float vAo; varying vec3 vP;
    uniform float uTd, uTh, uTs, uFront, uPuff, uTherm, uScan, uGlow, uEmber, uTime, uKind, uShow;
    ${NOISE}${HEAT}
    // Rough temperature of each point: heater, steam wall, drink, sleeve. It follows the design estimate, it is not a measurement.
    float tempAt(vec3 p){
      float r = length(p.xy), z = p.z, up = smoothstep(uFront + 8., uFront - 14., z), warm = clamp((uTd - 20.) / 20., 0., 1.);
      if (uKind < .5) return 20. + (uTh - 20.) * (.86 + .26 * exp(-pow((z - 26.) / 15., 2.) - pow(r / 24., 2.)));
      if (uKind < 1.5) return 20. + (uTh - 20.) * .94;
      if (uKind < 2.5) return z < 62. ? 20. + (uTh - 20.) * mix(.45, .86, smoothstep(10., 60., z)) : mix(20., 95., up);
      if (uKind < 3.5) return mix(20., 70. + .3 * uTd, up);
      if (uKind < 4.5) return min(94., uTd + warm * ((z - 112.) / 95. * 9. + smoothstep(22., 36., r) * 7. + (fbm(vec2(p.y * .07, z * .05 - uTime * .22)) - .5) * 13.));
      if (uKind < 5.5) return uTs + warm * (smoothstep(0., 70., z) * 3. + (1. - vAo) * 30.);
      if (uKind < 6.5) return 20. + uPuff * (8. + 64. * smoothstep(-6., 44., p.y)) + warm * 5.;
      if (uKind < 7.5) return 20. + (uTh - 20.) * .2;
      if (uKind < 8.5) return z > 100. ? 20. + uPuff * 70. : z < 40. && r > 36. ? uTs : 20. + (uTh - 20.) * .8;
      return 20.; }
    vec3 glow(){
      if (uKind > 4.5 && uKind < 5.5) return vec3(1., .21, .015) * uGlow * (1.25 * exp(-vP.z / 34.) + .16 * smoothstep(170., 20., vP.z)) * (.75 + .5 * (1. - vAo) * 4.);
      if (uKind < .5) return vec3(1., .16, .006) * uEmber * (.12 + 2.2 * pow(fbm(vP.yz * .17 + vec2(0., -uTime * .35)), 1.6));
      return vec3(0.); }
`;
  function dress(m, name, part) {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, part.u, { uKind: { value: KIND[name] } });
      s.vertexShader = 'attribute float ao; varying float vAo; varying vec3 vP; uniform vec3 uOff;\n' +
        s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vAo = ao; vP = position + vec3(0., 0., 90.) - uOff;');
      s.fragmentShader = HEAD + s.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (uShow < .999 && hash(floor(gl_FragCoord.xy * .7)) >= uShow) discard;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n if (uKind > 3.5 && uKind < 4.5) diffuseColor.rgb *= .8 + .55 * fbm(vec2(vP.y * .06, vP.z * .045 - uTime * .12));\n if (uKind < .5) diffuseColor.rgb *= 1. - .72 * uEmber;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow();')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo * vAo; reflectedLight.directDiffuse *= mix(1., vAo, .6);')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          if (uTherm > .5 && gl_FragCoord.x > uScan) { float lum = dot(gl_FragColor.rgb, vec3(.33)); gl_FragColor.rgb = heatColor(tempAt(vP)) * (.80 + .22 * smoothstep(.0, .9, lum)); gl_FragColor.a = 1.; }`);
    };
    return m;
  }

  /* ---------- 4. the parts, each able to show a solid cut face ----------
     The cut face uses the stencil buffer: count back faces up and front faces down in front of the cut, and wherever
     the count is not zero the knife is inside the part, so paint the flat cap there in the part's own colour. */
  const cut = new T.Plane(), cutLocal = new T.Plane(new T.Vector3(-1, 0, 0), 60);       // keeps x < constant
  const level = new T.Plane(), levelLocal = new T.Plane(new T.Vector3(0, 0, -1), 90);   // keeps z below the water line
  const LOOK = {        // roughness, metalness, clear coat, cut colour
    lid: [.42, 0, .25, '#e9e5dc'], flap: [.45, 0, 0, '#e2562a'], wall: [.3, .55, 0, '#8d949b'], drink: [.16, 0, .3, '#7a3a14'], sleeve: [.82, 0, 0, '#d8d0bf'],
    body: [.4, 0, .2, '#d9481d'], water: [.1, 0, .4, '#4fa9f2'], tab: [.42, 0, .15, '#d9481d'], pouch: [.95, 0, 0, '#e4dcc8'], tub: [.3, .85, 0, '#7d858c'], base: [.55, 0, 0, '#ded8ca'],
    strip: [.42, 0, .1, '#ff6a33'], film: [.22, 0, .5, '#eceeec']
  };
  const capGeo = (() => {
    const g = new T.BufferGeometry(), y = 150, z = 420;
    g.setAttribute('position', new T.BufferAttribute(new Float32Array([0, -y, -z, 0, y, -z, 0, y, z, 0, -y, z]), 3));
    g.setAttribute('normal', new T.BufferAttribute(new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  })();
  const ghost = side => new T.MeshBasicMaterial({ side, depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: T.AlwaysStencilFunc,
    stencilFail: side === T.BackSide ? T.IncrementWrapStencilOp : T.DecrementWrapStencilOp, stencilZFail: side === T.BackSide ? T.IncrementWrapStencilOp : T.DecrementWrapStencilOp,
    stencilZPass: side === T.BackSide ? T.IncrementWrapStencilOp : T.DecrementWrapStencilOp });
  const parts = {};
  let order = 1;
  function add(name, shapes) {
    const [rough, metal, coat, capHex] = LOOK[name];
    const p = parts[name] = { group: new T.Group(), u: { uShow: { value: 1 }, uOff: { value: new T.Vector3() } }, meshes: [], ghosts: [] };
    const planes = name === 'water' ? [cut, level] : [cut], i = order++;
    const mat = dress(new T.MeshPhysicalMaterial({ vertexColors: true, roughness: rough, metalness: metal, clearcoat: coat, clearcoatRoughness: .35, clippingPlanes: planes, side: T.FrontSide }), name, p);
    const backs = ghost(T.BackSide), fronts = ghost(T.FrontSide);
    backs.clippingPlanes = fronts.clippingPlanes = planes;
    for (const g of shapes) {
      const node = new T.Group(), main = new T.Mesh(g, mat), b = new T.Mesh(g, backs), f = new T.Mesh(g, fronts);
      main.renderOrder = 100; b.renderOrder = f.renderOrder = i;
      node.add(main, b, f); p.group.add(node); p.meshes.push(main); p.ghosts.push(b, f);
    }
    const capMat = dress(new T.MeshStandardMaterial({ vertexColors: true, roughness: name === 'drink' ? .5 : .8, metalness: 0, side: T.DoubleSide, envMapIntensity: .9,
      stencilWrite: true, stencilRef: 0, stencilFunc: T.NotEqualStencilFunc, stencilFail: T.ReplaceStencilOp, stencilZFail: T.ReplaceStencilOp, stencilZPass: T.ReplaceStencilOp }), name, p);
    if (name === 'water') capMat.clippingPlanes = [level];
    p.cap = new T.Mesh(plain(capGeo.clone(), capHex), capMat);
    p.cap.renderOrder = i + .5; p.cap.onAfterRender = r => r.clearStencil();
    cad.add(p.group, p.cap);
    return p;
  }
  for (const n of ['base', 'tub', 'pouch', 'body', 'sleeve', 'water', 'wall', 'drink', 'flap', 'tab', 'lid']) add(n, [geo[n]]);
  parts.water.meshes[0].visible = false;                                               // water only ever shows on the cut face

  /* the pull strip: five little boxes that follow the tab (drawn thicker than the real 0.15 mm film so you can see it) */
  const box = () => plain(new T.BoxGeometry(1, 1, 1), '#e2562a');
  const strip = add('strip', [box(), box(), box(), box(), box()]);
  const TH = .55;
  function setStrip(d) {
    const fold = Math.max(-11, 11 - d / 2), put = (i, w, y0, y1, z0, z1) => {
      const n = strip.group.children[i]; n.visible = y1 - y0 > .01 && z1 - z0 > .01;
      n.scale.set(w, Math.max(y1 - y0, .01), Math.max(z1 - z0, .01)); n.position.set(0, (y0 + y1) / 2, (z0 + z1) / 2 - 90);
    };
    put(0, 40, -11, fold, 62 - TH, 62);                          // still stuck over the ports
    put(1, 16, -34.7, fold + .2, 60.5 - TH, 60.5);               // folded back underneath
    put(2, 16, -34.7 - TH, -34.7, 0, 60.5);                      // down beside the heater
    put(3, 16, -38.3, -34.7, 0, TH);                             // under the edge of the sleeve
    put(4, 16, -38.3 - TH / 2, -38.3 + TH / 2, -d, TH);          // what has come out so far
    parts.tab.group.position.z = -d;
  }

  /* the peel film: a disc that rolls back over itself like a page */
  const filmR = 40.6, film = (() => {
    const N = 44, P = [], UV = [], I = [], id = {};
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      let u = i / N * 2 - 1, v = j / N * 2 - 1;
      const x = u * Math.sqrt(1 - v * v / 2) * filmR, y = v * Math.sqrt(1 - u * u / 2) * filmR;                 // square grid pulled into a circle
      id[i + ',' + j] = P.length / 3; P.push(x, y, 0); UV.push(.5 + x / 82, .5 + y / 82);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (x, y) => id[x + ',' + y]; I.push(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j), q(i + 1, j + 1), q(i, j + 1)); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(UV), 2));
    g.setAttribute('ao', new T.BufferAttribute(new Float32Array(P.length / 3).fill(1), 1)); g.setIndex(I); g.computeVertexNormals();
    const p = parts.film = { group: new T.Group(), u: { uShow: { value: 1 }, uOff: { value: new T.Vector3() } }, meshes: [], ghosts: [], flat: Float32Array.from(P), at: -1 };
    const print = words => {                                      // what is printed on the film: a half-moon to pull it by, and the one-way vent
      const art = document.createElement('canvas'), k = art.getContext('2d'), S = 512 / 82; art.width = art.height = 512;
      k.fillStyle = '#e4e7e6'; k.fillRect(0, 0, 512, 512); k.translate(256, 256);
      k.fillStyle = '#e2562a'; k.beginPath(); k.arc(0, 0, 35.5 * S, 0, Math.PI); k.fill();
      if (words) { k.fillStyle = '#fff3e4'; k.font = '900 ' + 13 * S + 'px Anybody, sans-serif'; k.textAlign = 'center'; k.fillText('PEEL', 0, 18 * S); }
      k.fillStyle = '#c9bfa6'; k.beginPath(); k.arc(0, -20 * S, 8 * S, 0, 7); k.fill(); k.fillStyle = '#8d846e'; k.beginPath(); k.arc(0, -20 * S, S, 0, 7); k.fill();
      const map = new T.CanvasTexture(art); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8; return map;
    };
    const skin = (side, map) => dress(new T.MeshPhysicalMaterial({ map, side, roughness: .3, clearcoat: .5, clippingPlanes: [cut] }), 'film', p);
    const m = new T.Mesh(g, skin(T.FrontSide, print(true))), under = new T.Mesh(g, skin(T.BackSide, print(false)));
    under.renderOrder = 101; p.group.add(under);
    m.renderOrder = 101; p.meshes.push(m); p.group.add(m); cad.add(p.group);
    return p;
  })();
  function setFilm(k) {                                          // k = 0 sealed, 1 peeled right off
    if (Math.abs(k - film.at) < 1e-4) return;
    film.at = k;
    const g = film.meshes[0].geometry, a = g.attributes.position, R = 8.5, line = -filmR - 1 + k * (filmR * 2 + 30);
    for (let i = 0; i < a.count; i++) {
      const x = film.flat[i * 3], y = film.flat[i * 3 + 1], s = line - y;
      if (s <= 0) a.setXYZ(i, x, y, 0);
      else if (s < Math.PI * R) a.setXYZ(i, x, line - R * Math.sin(s / R), R * (1 - Math.cos(s / R)));
      else a.setXYZ(i, x, line + s - Math.PI * R, 2 * R + (s - Math.PI * R) * .12);
    }
    a.needsUpdate = true; g.computeVertexNormals();
  }

  /* water falling from the eight ports onto the lime */
  const rain = new T.InstancedMesh(new T.SphereGeometry(1, 10, 8), new T.MeshPhysicalMaterial({ color: '#6fc0ff', roughness: .08, clearcoat: 1, clippingPlanes: [cut] }), 56);
  rain.renderOrder = 102; rain.frustumCulled = false; cad.add(rain);
  const seeds = Array.from({ length: 56 }, (_, i) => ({ x: [-13.5, -4.5, 4.5, 13.5][i % 4] + (Math.random() - .5) * 2.6, y: (i % 8 < 4 ? -4.5 : 4.5) + (Math.random() - .5) * 2.6, t: Math.random(), r: .55 + Math.random() * .6 }));

  /* steam: one flat sheet on the cut face for the gap round the drink, one soft plume above the lid */
  const gas = (() => {
    const inR = z => z < 69.5 ? 32.5 - Math.max(0, 69.5 - z) * .9 : 32.5 + 4.8 * (z - 69.5) / 98, outR = z => 35.9 + 4.1 * (z - 63.2) / 96.3, sh = [];
    for (const s of [-1, 1]) {
      const p = new T.Shape(), top = 163; p.moveTo(s * inR(66), 66 - 90);
      for (let z = 66; z <= top; z += 4) p.lineTo(s * inR(z), z - 90);
      for (let z = top; z >= 63.4; z -= 4) p.lineTo(s * Math.min(outR(z), z > 160 ? 42.5 : 99), z - 90);
      p.lineTo(s * 35.8, 63.4 - 90); p.lineTo(s * 20, 63.4 - 90); p.lineTo(s * 20, 65.2 - 90); sh.push(p);
    }
    const mid = new T.Shape(); mid.moveTo(-20, 63.4 - 90); mid.lineTo(20, 63.4 - 90); mid.lineTo(20, 67 - 90); mid.lineTo(-20, 67 - 90); sh.push(mid);
    const low = new T.Shape(); low.moveTo(-33.3, 40 - 90); low.lineTo(33.3, 40 - 90); low.lineTo(33.3, 60 - 90); low.lineTo(-33.3, 60 - 90); sh.push(low);
    const g = new T.ShapeGeometry(sh), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) a.setXYZ(i, 0, a.getX(i), a.getY(i));             // stand it up on the cut face
    const m = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { ...U, uAmt: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position + vec3(0., 0., 90.); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vP; uniform float uFront, uTime, uAmt, uTherm, uScan; ${NOISE}${HEAT}
        void main(){ float z = vP.z, up = smoothstep(uFront + 4., uFront - 18., z), n = fbm(vec2(vP.y * .11, z * .05 - uTime * 1.1));
          float a = uAmt * up * (.38 + .95 * n); vec3 c = vec3(1.);
          if (uTherm > .5 && gl_FragCoord.x > uScan) { c = heatColor(97. + 6. * n); a = uAmt * up; }
          gl_FragColor = vec4(c, clamp(a, 0., 1.)); }` }));
    m.renderOrder = 90; cad.add(m); return m;
  })();
  const plume = (() => {
    const m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uAmt: { value: 0 }, uTherm: U.uTherm, uScan: U.uScan },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vU; uniform float uTime, uAmt, uTherm, uScan; ${NOISE}${HEAT}
        void main(){ float y = vU.y, t = uTime;
          float sway = (noise(vec2(y * 1.7 - t * .42, 3.)) - .5) * .5 * y + (noise(vec2(y * 4. - t * .8, 9.)) - .5) * .16 * y;
          float x = (vU.x - .5 - sway) / mix(.085, .36, pow(y, .8));
          if (abs(x) > 1.9) discard;                             // nothing out here, so skip the costly part
          vec2 q = vec2(vU.x * 3.2, y * 2.6 - t * .62); q += (vec2(noise(q * 1.6 + t * .1), noise(q * 1.6 + 7.)) - .5) * 1.0;
          float n = fbm(q * 1.7), wisps = smoothstep(.34, .78, n);
          float a = exp(-x * x * 1.7) * smoothstep(0., .13, y) * pow(1. - y, 1.35) * mix(.75, 1., wisps) * (.35 + wisps) * uAmt;
          a *= smoothstep(y - .25, y + .1, uAmt * 1.3);
          vec3 c = vec3(1.); if (uTherm > .5 && gl_FragCoord.x > uScan) c = heatColor(30. + 66. * a);
          gl_FragColor = vec4(c, clamp(a, 0., .92)); }` }));
    m.renderOrder = 200; scene.add(m); return m;
  })();

  /* ---------- 5. one frame ---------- */
  const view = { w: 1, h: 1, dpr: 1 }, v = new T.Vector3(), mtx = new T.Matrix4(), cold = new T.Color('#3f7bff'), hot = new T.Color('#ff7a2a'), rimC = new T.Color();
  function resize(w, h) {
    view.w = w; view.h = h; view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(view.dpr); renderer.setSize(w, h, false);
  }
  const EASY = { cx: 0, cy: 0, px: 400, yaw: 0, pitch: 0, roll: 0, focus: 0, slice: 0, tab: 0, film: 0, lid: 0, lidOn: 1, water: 1, rain: 0, gas: 0, front: 0, plume: 0, puff: 0, glow: 0, ember: 0,
    warm: 0, td: 20, th: 20, ts: 20, therm: 0, scan: 0, apart: 0, pick: null, pickMix: 0, time: 0 };
  /* where each part goes when the cup comes apart: x and z shift in two columns, as on the parts drawing */
  const APART = { lid: [-1, 44], film: [-1, 28], flap: [-1, 12], wall: [-1, -26], drink: [-1, -26], sleeve: [-1, -108], body: [1, 38], water: [1, 38], strip: [1, -8], tab: [1, -8], pouch: [1, -48], tub: [1, -100], base: [1, -128] };
  let last = EASY;

  function draw(s) {
    s = last = Object.assign({}, EASY, s);
    const sliced = s.slice > .002, xc = 50 - 47 * s.slice;            // the knife travels from outside the cup to 3 mm short of the middle
    // place the cup: distance sets its height in pixels, a shifted lens sets where it sits
    const dist = TALL / 2 / Math.tan(FOV * Math.PI / 360) * (view.h / Math.max(s.px, 1));
    camera.aspect = view.w / view.h; camera.position.set(0, 0, dist); camera.near = Math.max(20, dist - 700); camera.far = dist + 900;
    camera.setViewOffset(view.w, view.h, view.w / 2 - s.cx, view.h / 2 - s.cy, view.w, view.h);
    tilt.rotation.set(s.pitch, 0, s.roll); spin.rotation.y = s.yaw; cad.position.set(0, -s.focus, 0);

    U.uTd.value = s.td; U.uTh.value = s.th; U.uTs.value = s.ts; U.uFront.value = s.front; U.uPuff.value = s.puff; U.uTherm.value = s.therm;
    U.uScan.value = s.scan * view.dpr; U.uGlow.value = s.glow; U.uEmber.value = s.ember; U.uTime.value = s.time;
    rimC.copy(cold).lerp(hot, s.warm); rims.forEach(l => { l.color.copy(rimC); l.intensity = 1.1; });

    setStrip(s.tab); setFilm(s.film);
    const wide = 60 * s.apart;
    for (const n in parts) {
      const p = parts[n], [dx, dz] = APART[n], zUp = dz * s.apart;
      const lift = n === 'lid' ? s.lid : n === 'film' ? Math.max(0, s.film - .72) * 150 : 0;
      p.group.position.set(dx * wide, n === 'lid' ? s.lid * .42 : 0, zUp + lift + (n === 'film' ? 168.65 - 90 : 0) - (n === 'tab' ? s.tab : 0));
      p.group.rotation.x = n === 'lid' ? -s.lid * .0075 : 0;
      let show = n !== 'film' ? 1 : s.film > .002 && s.lid < 6 ? 0 : 1 - Math.min(1, Math.max(0, (s.film - .8) / .2));      // the film can only peel with the lid off
      if (s.pick) show *= n === s.pick || (s.pick === 'strip' && n === 'tab') ? 1 : 1 - s.pickMix;
      p.u.uShow.value = show;
      p.group.visible = show > .01;
      const capped = sliced && show > .01 && s.lid < 1 && s.apart < .01 && !(n === 'water' && s.water < .01);
      for (const g of p.ghosts) g.visible = capped;
      if (p.cap) { p.cap.visible = capped; p.cap.position.x = xc - .02; }
    }
    parts.drink.group.visible = parts.drink.group.visible && s.apart < .4;
    cutLocal.constant = sliced ? xc : 1e4; levelLocal.constant = 62 + 58.5 * s.water - 90;

    // falling drops
    rain.visible = s.rain > .01 && sliced;
    if (rain.visible) seeds.forEach((d, i) => {
      const k = (d.t + s.time * 2.1) % 1, z = 60 - k * k * 19, r = d.r * Math.min(1, s.rain * 1.4) * (k < .04 ? k * 25 : 1);
      rain.setMatrixAt(i, mtx.makeScale(r * .8, r * .8, r * (1.1 + k * 1.6)).setPosition(d.x, d.y, z - 90));
    }), rain.instanceMatrix.needsUpdate = true;

    gas.visible = sliced && s.gas > .01 && s.apart < .01; gas.position.x = xc + .15; gas.material.uniforms.uAmt.value = s.gas;
    scene.updateMatrixWorld();
    cut.copy(cutLocal).applyMatrix4(cad.matrixWorld); level.copy(levelLocal).applyMatrix4(cad.matrixWorld);

    // the plume starts at the steam slots, at the back of the lid, and always faces the viewer
    plume.visible = s.plume > .01;
    if (plume.visible) {
      v.set(0, 41, 179 - 90).applyMatrix4(cad.matrixWorld);
      plume.scale.set(150, 170, 1); plume.position.set(v.x, v.y + 82, v.z - 2); plume.material.uniforms.uAmt.value = s.plume;
    }
    renderer.render(scene, camera);
  }

  /* where a point of the cup (CAD millimetres) lands on the page, in pixels */
  function toScreen(x, y, z) {
    v.set(x, y, z - 90).applyMatrix4(cad.matrixWorld).project(camera);
    return [(v.x + 1) / 2 * view.w, (1 - v.y) / 2 * view.h, v.z];
  }
  return { draw, resize, toScreen, TALL, names: Object.keys(parts), info: () => renderer.info.render };
};

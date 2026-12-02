/* Egg3D — original 3D egg (three.js r149, UMD global THREE) */
window.Egg3D = (() => {
  const T = window.THREE;
  const SKINS = {
    egg:     { name: 'Egg',     color: 0xf6efe2, rough: .32, metal: 0,   irid: .85, iridIOR: 1.35, thick: [180, 520], sheen: .6, sheenColor: 0xfff1d6, clear: 1,  speck: 0x8a7a5c, speckA: .10 },
    golden:  { name: 'Golden',  color: 0xffbf2e, rough: .26, metal: .85, envI: 1.9, irid: .25, iridIOR: 1.3,  thick: [200, 400], sheen: 0,  sheenColor: 0xffffff, clear: .8, speck: 0x8a5a00, speckA: .06 },
    diamond: { name: 'Diamond', color: 0xc4e0ff, rough: .02, metal: .05, envI: 3.4, irid: 1,   iridIOR: 2.4,  thick: [260, 1200], sheen: 0,  sheenColor: 0xffffff, clear: 1,  speck: 0x7aa6d8, speckA: 0, facets: true },
    cocoon:  { name: 'Cocoon',  color: 0xffffff, rough: .12, metal: .1,  envI: .6, irid: .3, iridIOR: 1.5,  thick: [300, 700], sheen: 0,  sheenColor: 0xffffff, clear: 1,  speck: 0x000000, speckA: 0, network: true },
  };
  // egg profile: t in [0,π] from bottom (0) to top (π)
  const profile = (t) => {
    const y = -Math.cos(t) * 1.28;
    const r = Math.sin(t) * 0.94 * (1 - 0.13 * (y / 1.28)) ;
    return new T.Vector2(Math.max(r, 1e-4), y);
  };
  const SEAM = 0.62 * Math.PI; // crack line height
  function lathe(t0, t1, n) { const pts = []; for (let i = 0; i <= n; i++) pts.push(profile(t0 + (t1 - t0) * i / n)); const g = new T.LatheGeometry(pts, 112); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, (t0 + (t1 - t0) * uv.getY(i)) / Math.PI); uv.needsUpdate = true; return g; }

  function envMap(renderer) {
    // small studio: soft box lights around the egg → nice clearcoat + iridescent reflections
    const scene = new T.Scene(); scene.background = new T.Color(0x202024);
    const box = new T.BoxGeometry();
    const room = new T.Mesh(new T.BoxGeometry(12, 8, 12), new T.MeshBasicMaterial({ color: 0x18181c, side: T.BackSide })); scene.add(room);
    const L = (c, x, y, z, sx, sy, sz) => { const m = new T.Mesh(box, new T.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); scene.add(m); };
    L(0xffffff, -3.2, 2.2, 2.5, 2.4, 3.2, .1);   // key softbox
    L(0xfff0d8, 3.5, 1.2, -1.5, .1, 3.5, 2.2);   // warm rim
    L(0x9fc4ff, 0, 3.9, 0, 4, .1, 4);            // top
    L(0xffd9a0, 2.2, -2.6, 2.8, 3, .1, 1.5);      // warm floor bounce
    L(0x8a96ff, -4, -.5, -2.5, .1, 2, 2);         // cool fill
    const pm = new T.PMREMGenerator(renderer); const tex = pm.fromScene(scene, .02).texture; pm.dispose(); return tex;
  }
  const canvas2 = (hi) => { const c = document.createElement('canvas'); c.width = hi ? 2048 : 1024; c.height = hi ? 1024 : 512; const x = c.getContext('2d'); if (hi) x.scale(2, 2); return [c, x]; };
  function shellTexture(skin, crack = 0) {
    const [c, x] = canvas2(skin.network);
    x.fillStyle = '#fff'; x.fillRect(0, 0, 1024, 512);
    // speckles (deterministic)
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const col = new T.Color(skin.speck);
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${col.r * 255 | 0},${col.g * 255 | 0},${col.b * 255 | 0},${skin.speckA * (0.3 + rnd())})`; x.beginPath(); x.arc(rnd() * 1024, rnd() * 512, 0.6 + rnd() * 2.2, 0, 7); x.fill(); }
    if (skin.facets) { // facet edges: slightly darker field, bright edges
      x.fillStyle = '#eef5fc'; x.fillRect(0, 0, 1024, 512); x.strokeStyle = 'rgba(255,255,255,1)'; x.lineWidth = 2.5;
      let q = 3; const rq = () => (q = (q * 16807) % 2147483647) / 2147483647; // pastel "fire" per facet
      facetGrid((tri) => { x.beginPath(); x.moveTo(...tri[0]); x.lineTo(...tri[1]); x.lineTo(...tri[2]); x.closePath(); const h = rq() * 360, l = 88 + rq() * 10; x.fillStyle = `hsl(${h | 0},${rq() < .45 ? 90 : 30}%,${l | 0}%)`; x.fill(); x.stroke(); });
    }
    if (skin.network) { // deep blue glass: lighter blue on top, violet at the bottom (canvas y=0 is the top of the egg)
      const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#173c9e'); g.addColorStop(.3, '#08154a'); g.addColorStop(.72, '#040a2a'); g.addColorStop(1, '#30127a');
      x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
      // the far side of the network, seen through the glass: shifted half a turn, mirrored, dim and soft → depth
      x.save(); x.globalAlpha = .32; x.filter = 'blur(1.5px)'; x.translate(1024, 0); x.scale(-1, 1); x.drawImage(netLayer('base'), 512, 0, 1024, 512); x.drawImage(netLayer('base'), -512, 0, 1024, 512); x.restore();
      x.drawImage(netLayer('base'), 0, 0, 1024, 512);
    }
    if (crack > 0) {
      // zigzag crack around the seam; v of seam in lathe uv = SEAM/π (v along profile)
      const vy = (1 - SEAM / Math.PI) * 512; x.strokeStyle = 'rgba(40,24,6,.85)'; x.lineWidth = 3.2; x.lineJoin = 'round';
      x.beginPath(); let px = 0; x.moveTo(0, vy); s = 99;
      while (px < 1024 * crack) { px += 26 + rnd() * 22; x.lineTo(px, vy + (rnd() - .5) * 34); }
      x.stroke(); x.lineWidth = 1.4; // hairlines
      for (let i = 0; i < 1024 * crack; i += 90) { x.beginPath(); x.moveTo(i, vy); x.lineTo(i + 18 + rnd() * 20, vy + (rnd() - .5) * 70); x.stroke(); }
    }
    const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.anisotropy = 4; return t;
  }
  // facet triangles tile seamlessly in u (24 columns), 12 rows along the profile
  function facetGrid(cb) {
    const C = 24, Rw = 12, w = 1024 / C, h = 512 / Rw;
    for (let r = 0; r < Rw; r++) for (let c = 0; c < C; c++) {
      const o = (r % 2) * w / 2, x0 = c * w + o, y0 = r * h, y1 = y0 + h;
      cb([[x0, y0], [x0 + w, y0], [x0 + w / 2, y1]], r * C * 2 + c * 2); cb([[x0 + w / 2, y1], [x0 + w, y0], [x0 + w * 1.5, y1]], r * C * 2 + c * 2 + 1);
      if (o) { cb([[x0 - w / 2, y1], [x0, y0], [x0 + w / 2, y1]], 9000 + r * C + c); }
    }
  }
  // a network of nodes on the egg (great-circle links between near neighbours), drawn in uv space; colours follow cocoon's blue→violet ramp
  const NET = (() => { let q = 17; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; const P = [];
    for (let i = 0; i < 64; i++) { const z = (i + .5) / 64 * 2 - 1, ph = i * 2.39996 + (r() - .5) * .5, rr = Math.sqrt(1 - z * z); P.push([rr * Math.cos(ph), z * .985, rr * Math.sin(ph)].map(c => c + (r() - .5) * .12)); }
    P.forEach(p => { const l = Math.hypot(...p); p.forEach((c, k) => p[k] = c / l); });
    const E = new Set(); P.forEach((p, i) => { P.map((o, j) => [j, Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2])]).filter(d => d[0] !== i).sort((a, b) => a[1] - b[1]).slice(0, 3).forEach(([j]) => E.add(i < j ? i + '-' + j : j + '-' + i)); });
    return { P, E: [...E].map(e => e.split('-').map(Number)) }; })();
  const uvOf = p => [((Math.atan2(p[2], p[0]) / (2 * Math.PI)) + 1) % 1 * 1024, Math.acos(Math.max(-1, Math.min(1, p[1]))) / Math.PI * 512];
  const ramp = y => { const st = [[0, [97, 216, 255]], [.34, [48, 136, 255]], [.7, [160, 98, 255]], [1, [210, 53, 255]]]; for (let i = 1; i < st.length; i++) if (y <= st[i][0]) { const [a0, c0] = st[i - 1], [a1, c1] = st[i], k = (y - a0) / (a1 - a0); return c0.map((c, n) => c + (c1[n] - c) * k | 0); } return st[3][1]; };
  const NL = {};
  function netLayer(kind) { // cached transparent layers of the network
    if (NL[kind]) return NL[kind]; const [c, x] = canvas2(true);
    ({ base: () => network(x, .5, .8, .7), glow: () => network(x, .55, 2.4, 1.3), core: () => network(x, 1, .55, .9) })[kind](); return (NL[kind] = c);
  }
  function network(x, alpha, w, nodeR = 1) {
    x.lineCap = 'round';
    for (const [i, j] of NET.E) { const a = NET.P[i], b = NET.P[j], pts = [];
      for (let k = 0; k <= 24; k++) { const t = k / 24, p = a.map((c, n) => c + (b[n] - c) * t), l = Math.hypot(...p); pts.push(uvOf(p.map(c => c / l))); }
      for (let k = 1; k < pts.length; k++) { let [x0, y0] = pts[k - 1], [x1, y1] = pts[k]; if (Math.abs(x1 - x0) > 512) x1 += x1 < x0 ? 1024 : -1024;
        const c = ramp((y0 + y1) / 1024); x.strokeStyle = `rgba(${c},${alpha})`; x.lineWidth = w * (1 + Math.abs((y0 - 256) / 256) * 1.2); // widen near poles (uv stretch)
        for (const off of [0, -1024, 1024]) { x.beginPath(); x.moveTo(x0 + off, y0); x.lineTo(x1 + off, y1); x.stroke(); } } }
    for (const p of NET.P) { const [u, v] = uvOf(p), c = ramp(v / 512); for (const off of [0, -1024, 1024]) { const g = x.createRadialGradient(u + off, v, 0, u + off, v, 7 * nodeR); g.addColorStop(0, `rgba(255,255,255,${Math.min(1, alpha + .3)})`); g.addColorStop(.25, `rgba(255,255,255,${alpha * .9})`); g.addColorStop(.45, `rgba(${c},${alpha})`); g.addColorStop(1, `rgba(${c},0)`); x.fillStyle = g; x.fillRect(u + off - 20, v - 20, 40, 40); } }
  }
  const DETAIL = {};
  function detailMap(skin) {
    const key = skin.facets ? 'facets' : skin.network ? 'network' : null; if (!key) return null; if (DETAIL[key]) return DETAIL[key];
    const [c, x] = canvas2(key === 'network');
    if (key === 'facets') { // tangent-space normal map: every facet tilts its own way
      x.fillStyle = 'rgb(128,128,255)'; x.fillRect(0, 0, 1024, 512); let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      facetGrid((tri) => { const nx = (rnd() - .5) * 1.25, ny = (rnd() - .5) * 1.25, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        x.fillStyle = `rgb(${(nx * .5 + .5) * 255 | 0},${(ny * .5 + .5) * 255 | 0},${(nz * .5 + .5) * 255 | 0})`; x.beginPath(); x.moveTo(...tri[0]); x.lineTo(...tri[1]); x.lineTo(...tri[2]); x.closePath(); x.fill(); });
    } else { // emissive: the glowing network
      // inner light: the glass glows faintly — blue at the top, violet at the bottom
      const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#0a2260'); g.addColorStop(.4, '#020718'); g.addColorStop(.7, '#03031a'); g.addColorStop(1, '#300c5c');
      x.fillStyle = g; x.fillRect(0, 0, 1024, 512); x.globalCompositeOperation = 'lighter';
      x.save(); x.globalAlpha = .35; x.filter = 'blur(2px)'; x.translate(1024, 0); x.scale(-1, 1); x.drawImage(netLayer('base'), 512, 0, 1024, 512); x.drawImage(netLayer('base'), -512, 0, 1024, 512); x.restore();
      x.filter = 'blur(4px)'; x.drawImage(netLayer('glow'), 0, 0, 1024, 512); x.filter = 'none'; x.drawImage(netLayer('core'), 0, 0, 1024, 512);
    }
    const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.anisotropy = 8; if (key === 'network') t.encoding = T.sRGBEncoding; return (DETAIL[key] = t);
  }
  function material(skin, env, crack) {
    return new T.MeshPhysicalMaterial({
      color: skin.color, roughness: skin.rough, metalness: skin.metal, envMap: env, envMapIntensity: skin.envI || 1.15,
      clearcoat: skin.clear, clearcoatRoughness: .12, iridescence: skin.irid, iridescenceIOR: skin.iridIOR, iridescenceThicknessRange: skin.thick,
      sheen: skin.sheen, sheenColor: new T.Color(skin.sheenColor), sheenRoughness: skin.sheenRough || .5, map: shellTexture(skin, crack),
      ...(skin.facets ? { normalMap: detailMap(skin), normalScale: new T.Vector2(1.3, 1.3) } : {}), ...(skin.network ? { emissive: new T.Color(0xffffff), emissiveMap: detailMap(skin), emissiveIntensity: 1.15 } : {}),
    });
  }

  function create(canvas, opts = {}) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(canvas.clientWidth || 300, canvas.clientHeight || 300, false);
    renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    const scene = new T.Scene(); const env = envMap(renderer);
    const camera = new T.PerspectiveCamera(28, 1, .1, 50); camera.position.set(0, .1, 7.2);
    const key = new T.DirectionalLight(0xffffff, .8); key.position.set(-3, 4, 5); scene.add(key);
    const rim = new T.DirectionalLight(0xffe2b0, .9); rim.position.set(4, 1, -3); scene.add(rim);
    const glow = new T.PointLight(0xffc860, 0, 6); glow.position.set(0, .3, .2); scene.add(glow);
    const group = new T.Group(); scene.add(group);
    const pivot = new T.Group(); group.add(pivot);
    let skinKey = opts.skin || 'egg', mat = material(SKINS[skinKey], env, 0);
    const bottom = new T.Mesh(lathe(0, SEAM, 72), mat), top = new T.Mesh(lathe(SEAM, Math.PI, 40), mat);
    const seamY = profile(SEAM).y; const topPivot = new T.Group(); topPivot.position.y = seamY; top.position.y = -seamY; topPivot.add(top);
    pivot.add(bottom); pivot.add(topPivot);
    // inner glow core (visible when the top lifts)
    const core = new T.Mesh(new T.SphereGeometry(.55, 32, 16), new T.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0 })); core.position.y = seamY - .2; pivot.add(core);

    // neon rim + outer halo (cocoon): fresnel shells, cyan at the top → magenta at the bottom
    const rimV = `varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vY = position.y; gl_Position = projectionMatrix * mv; }`;
    const rimF = (pw, k, back) => `uniform float op; varying vec3 vN; varying vec3 vV; varying float vY; void main(){ float f = ${back ? 'pow(max(0.,-dot(normalize(vN),vV)), ' + pw + ')' : 'pow(1. - max(0.,dot(normalize(vN),vV)), ' + pw + ')'};
      vec3 top = vec3(.38,.85,1.), mid = vec3(.19,.53,1.), bot = vec3(.82,.21,1.); float t = clamp((vY + 1.28) / 2.56, 0., 1.);
      vec3 c = t > .5 ? mix(mid, top, (t - .5) * 2.) : mix(bot, mid, t * 2.); float a = clamp(f * ${k} * op, 0., 1.); gl_FragColor = vec4(c * a, a); }`;
    const rimMat = (pw, k, back) => new T.ShaderMaterial({ uniforms: { op: { value: 0 } }, vertexShader: rimV, fragmentShader: rimF(pw, k, back), transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor, side: back ? T.BackSide : T.FrontSide });
    const full = lathe(0, Math.PI, 96);
    const rimM = new T.Mesh(full, rimMat('3.', '1.25', false)); rimM.scale.setScalar(1.004);
    const halo = new T.Mesh(full, rimMat('2.6', '.95', true)); halo.scale.setScalar(1.12);
    rimM.renderOrder = 2; halo.renderOrder = 1; pivot.add(halo); pivot.add(rimM);
    const rimOn = () => { const on = !!SKINS[skinKey].network; rimM.visible = halo.visible = on; };
    rimOn();
    const st = { rotY: 0, tiltX: 0, tiltY: 0, tx: 0, ty: 0, sq: 0, sqV: 0, wob: 0, wobV: 0, lift: 0, crack: 0, spin: .35, spinV: 0, drag: false, dragX: 0, running: false, last: 0, appear: 1, appearT: 0 };
    let raf = 0;
    function setSkin(k) { skinKey = k; rimOn(); const old = mat; mat = material(SKINS[k], env, st.crack); bottom.material = mat; top.material = mat; old.map && old.map.dispose(); old.dispose(); }
    function setCrack(c) { st.crack = c; const old = mat.map; mat.map = shellTexture(SKINS[skinKey], c); mat.needsUpdate = true; old && old.dispose(); }
    function frame(now) {
      const dt = Math.min(.05, (now - st.last) / 1000) / (window.__K || 1); st.last = now;
      if (!st.drag) { st.rotY += (st.spin + st.spinV) * dt; st.spinV *= Math.exp(-1.1 * dt); }
      if (!st.drag) st.dragX *= Math.exp(-5 * dt);
      // springs: squash & wobble
      st.sqV += (-170 * st.sq - 11 * st.sqV) * dt; st.sq += st.sqV * dt;
      st.wobV += (-120 * st.wob - 7 * st.wobV) * dt; st.wob += st.wobV * dt;
      st.tiltX += (st.tx - st.tiltX) * (1 - Math.exp(-7 * dt)); st.tiltY += (st.ty - st.tiltY) * (1 - Math.exp(-7 * dt));
      if (st.appear < 1) { st.appearT += dt; const k = Math.min(1, st.appearT / .7); st.appear = k; }
      const ap = st.appear < 1 ? (1 - Math.pow(1 - st.appear, 3)) * (1 + .12 * Math.sin(st.appear * Math.PI)) : 1;
      const bob = Math.sin(now / 1000 / (window.__K || 1) * 1.6) * .045;
      group.position.y = bob; group.rotation.x = st.tiltX + st.dragX; group.rotation.z = -st.tiltY * .5 + st.wob;
      pivot.rotation.y = st.rotY + st.tiltY;
      pivot.scale.set((1 + st.sq * .6) * ap, (1 - st.sq) * ap, (1 + st.sq * .6) * ap);
      topPivot.position.y = seamY + st.lift * 1.4; topPivot.rotation.z = st.lift * .9; topPivot.rotation.x = -st.lift * .35;
      core.material.opacity = Math.min(1, st.lift * 2.2) * .9; glow.intensity = st.lift * 4;
      rimM.material.uniforms.op.value = halo.material.uniforms.op.value = Math.max(0, 1 - st.lift * 4);
      renderer.render(scene, camera);
      if (opts.onFrame) opts.onFrame(bob, st);
      if (st.running) raf = requestAnimationFrame(frame);
    }
    function start() { if (st.running) return; st.running = true; st.last = performance.now(); raf = requestAnimationFrame(frame); }
    function stop() { st.running = false; cancelAnimationFrame(raf); }
    function poke(strength = 1) { st.sqV += 3.2 * strength; st.wobV += (Math.random() - .5) * 3 * strength; }
    function tilt(nx, ny) { st.ty = nx * .5; st.tx = ny * .3; }
    // drag to spin (with inertia) — the main interaction instead of taps
    function dragStart() { st.drag = true; st.spinV = 0; }
    function dragMove(dx, dy) { st.rotY += dx * 0.014; st.dragX = Math.max(-.45, Math.min(.45, st.dragX + dy * 0.004)); }
    function dragEnd(vx) { st.drag = false; st.spinV = Math.max(-28, Math.min(28, vx * 0.014)); if (Math.abs(st.spinV) > 3) st.wobV += Math.sign(st.spinV) * .6; }
    const speed = () => Math.abs(st.spin + st.spinV);
    async function hatch(K = 1) {
      const w = ms => new Promise(r => setTimeout(r, ms * K));
      for (let i = 1; i <= 4; i++) { setCrack(i / 4); st.wobV += (i % 2 ? 1 : -1) * 4; st.sqV += 1.5; await w(170); }
      const t0 = performance.now(); await new Promise(res => { const step = t => { const k = Math.min(1, (t - t0) / (520 * K)); st.lift = 1 - Math.pow(1 - k, 3); if (k < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
    }
    function reset() { st.lift = 0; setCrack(0); st.appear = 0; st.appearT = 0; }
    function snapshot(k, size = 256, crackLift = 0) {
      // render a still of a skin (used for inline cards, trays, lists)
      const prevSkin = skinKey, prev = { ...st }; const w = canvas.width, h = canvas.height;
      if (k !== skinKey) setSkin(k); if (crackLift) { setCrack(1); st.lift = crackLift; }
      group.position.y = 0; group.rotation.set(.12, 0, 0); pivot.rotation.y = .6; pivot.scale.set(1, 1, 1);
      topPivot.position.y = seamY + st.lift * 1.4; topPivot.rotation.z = st.lift * .9; topPivot.rotation.x = -st.lift * .35; core.material.opacity = st.lift ? .9 : 0; glow.intensity = st.lift * 4; rimM.material.uniforms.op.value = halo.material.uniforms.op.value = st.lift ? 0 : 1;
      renderer.setSize(size, size, false); renderer.setPixelRatio(1); const cz = camera.position.z; camera.position.z = crackLift ? 6.2 : 5.5; renderer.render(scene, camera); camera.position.z = cz;
      const url = canvas.toDataURL('image/png');
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(300, 300, false); canvas.width = w; canvas.height = h;
      Object.assign(st, prev); if (crackLift) setCrack(prev.crack); if (prevSkin !== skinKey) setSkin(prevSkin);
      return url;
    }
    frame(performance.now());
    return { start, stop, poke, tilt, hatch, reset, setSkin, snapshot, dragStart, dragMove, dragEnd, speed, get skin() { return skinKey; }, st };
  }
  // ---- league emblems: beveled metal shield (egg-shaped), enamel inset, raised star, rank pips → PNG data URLs
  function emblems(W = 200) {
    const H = Math.round(W * 1.18), cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2;
    const r = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(W * 2, H * 2, false);
    r.outputEncoding = T.sRGBEncoding; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1;
    const env = (() => { const sc = new T.Scene(), box = new T.BoxGeometry();
      sc.add(new T.Mesh(new T.BoxGeometry(12, 8, 12), new T.MeshBasicMaterial({ color: 0x2a2b31, side: T.BackSide })));
      const Lb = (c, x, y, z, sx, sy, sz) => { const m = new T.Mesh(box, new T.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); sc.add(m); };
      Lb(0xffffff, -3, 2.4, 3, 3.4, 3.6, .1); Lb(0xffffff, 3.4, 1, 2, .1, 4, 3); Lb(0xffffff, 0, 3.9, 0, 6, .1, 6); Lb(0x9a9aa6, 0, -3.9, 0, 6, .1, 6); Lb(0xfff2df, 2.5, -1.5, 4, 3, 1.2, .1); Lb(0x111114, 0, 0, 5.9, 3, 2, .1);
      const pm = new T.PMREMGenerator(r); const t = pm.fromScene(sc, .03).texture; pm.dispose(); return t; })(), scene = new T.Scene(), cam = new T.PerspectiveCamera(24, W / H, .1, 50); cam.position.set(0, 0, 7.4);
    const kl = new T.DirectionalLight(0xffffff, 2.2); kl.position.set(-3, 4, 5); scene.add(kl);
    const rl = new T.DirectionalLight(0xfff0dc, 1.6); rl.position.set(4, -1, 2); scene.add(rl);
    const tl = new T.DirectionalLight(0xbcd4ff, 1.2); tl.position.set(0, 5, 1); scene.add(tl);
    const egg2 = (k) => { const sh = new T.Shape(), n = 64; for (let i = 0; i <= n; i++) { const p = profile(i / n * Math.PI); i ? sh.lineTo(p.x * k, p.y * k) : sh.moveTo(p.x * k, p.y * k); } for (let i = n - 1; i > 0; i--) { const p = profile(i / n * Math.PI); sh.lineTo(-p.x * k, p.y * k); } return sh; };
    const eggPath = (k) => { const sh = new T.Path(), n = 64; for (let i = 0; i <= n; i++) { const p = profile(i / n * Math.PI); i ? sh.lineTo(p.x * k, p.y * k) : sh.moveTo(p.x * k, p.y * k); } for (let i = n - 1; i > 0; i--) { const p = profile(i / n * Math.PI); sh.lineTo(-p.x * k, p.y * k); } return sh; };
    const star = (R, r0) => { const sh = new T.Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r0 : R; i ? sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } return sh; };
    const ex = (sh, d, b, seg = 6) => { const g = new T.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: b, bevelSize: b * .85, bevelSegments: seg, curveSegments: 48 }); g.translate(0, 0, -d / 2); return g; };
    const L = [
      { m: 0xd9874a, e: 0x3a1306 }, { m: 0xf2f5fa, e: 0x18213a }, { m: 0xffbe2a, e: 0x4a2100 },
      { m: 0xbfe9ff, e: 0x07324f, irid: .35 }, { m: 0xc9b8ff, e: 0x1e0a5a, irid: 1, gem: true },
    ];
    const ringSh = egg2(.92); ringSh.holes.push(eggPath(.72));
    const ring = ex(ringSh, .2, .08, 8), plate = ex(egg2(.8), .08, .02), enamelG = ex(egg2(.74), .03, .015), st = ex(star(.34, .14), .06, .04);
    const out = [];
    L.forEach((c, i) => {
      const metal = new T.MeshPhysicalMaterial({ color: new T.Color(c.m).convertSRGBToLinear(), metalness: c.gem ? .9 : 1, roughness: c.gem ? .1 : .17, envMap: env, envMapIntensity: c.gem ? 1.6 : 1.25, clearcoat: .8, clearcoatRoughness: .08, iridescence: c.irid || 0, iridescenceIOR: 2.1, iridescenceThicknessRange: [250, 900] });
      const enamel = new T.MeshPhysicalMaterial({ color: new T.Color(c.e).convertSRGBToLinear(), metalness: 0, roughness: .2, envMap: env, envMapIntensity: .6, clearcoat: 1, clearcoatRoughness: .03 });
      const g = new T.Group();
      g.add(new T.Mesh(ring, metal));
      const pl = new T.Mesh(plate, metal); pl.position.z = -.06; g.add(pl);
      const en = new T.Mesh(enamelG, enamel); en.position.z = .0; g.add(en);
      const s1 = new T.Mesh(st, metal); s1.position.set(0, .1, .1); g.add(s1);
      for (let k = 0; k <= i; k++) { const pip = new T.Mesh(new T.SphereGeometry(.05, 24, 14), metal); pip.scale.z = .7; pip.position.set((k - i / 2) * .15, -.46, .06); g.add(pip); }
      g.rotation.set(.12, -.36, .02); scene.add(g);
      r.render(scene, cam); out.push(cv.toDataURL('image/png'));
      scene.remove(g); metal.dispose(); enamel.dispose();
    });
    r.dispose(); return out;
  }
  return { create, SKINS, emblems, _int: { profile, envMap, shellTexture, material, SEAM, lathe } };
})();

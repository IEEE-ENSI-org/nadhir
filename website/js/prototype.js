/* NADHIR prototype preview: full-screen 3D view of the monitoring box for the booth.
   Reuses the enclosure from model3d.js and adds status lights, labelled parts and an
   "installed" view in front of a substation panel (three dials + alarm lamps). */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const STATES = {
    NORMAL: { title: "Normal", text: "Green light. The camera reads the dials every 2 s; nothing to report.", oil: 62, winding: 76, pressure: 1.2, lamp: null },
    WATCH: { title: "Watch", text: "Orange light. Oil passed 85 °C or rises too fast: the on-call electrician gets a message.", oil: 89, winding: 101, pressure: 1.5, lamp: null },
    INTERVENE_NOW: { title: "Intervene now", text: "Red light blinking, buzzer on. Limit reached or two signals agree (dial + red lamp + siren): guard and electrician alerted, escalation starts.", oil: 106, winding: 124, pressure: 2.2, lamp: "red" },
    FAULT: { title: "Fault", text: "Short orange blink every 2 s: no camera image or no network. Silence is an alarm too: the server raises SYSTEM OFFLINE.", oil: 62, winding: 76, pressure: 1.2, lamp: null },
  };
  // Anchors in model coordinates (+Y up, +Z toward the front cover), with the face normal
  // used to hide a label when its part turns away from the viewer.
  const PARTS = [
    { id: "camera", label: "Camera", at: [-0.49, 0.15, 0.95], n: [0, 0, 1],
      text: "Reads the analog dials and alarm lamps from a distance. A YOLOv8 model on the Raspberry Pi turns each image into values with a confidence score. An unreadable dial is reported as “check needed”, never guessed." },
    { id: "mic", label: "Microphone", at: [0.62, 0.26, 0.68], n: [0, 0, 1],
      text: "Listens for the site's own alarm siren and matches it against a recorded reference, so other noises (a truck reversing, a phone) are ignored." },
    { id: "leds", label: "Status lights + buzzer", at: [0.62, -0.2, 0.69], n: [0, 0, 1],
      text: "Green, orange and red lights plus a buzzer show the box's own decision on site. They keep working if Wi-Fi or the dashboard is down." },
    { id: "mount", label: "Mounting ears", at: [1.55, 0.72, -0.5], n: [1, 0, 0],
      text: "Bolts to a wall or bracket facing the panel. Nothing is wired into the substation equipment: NADHIR is fully non-invasive." },
    { id: "inside", label: "Inside: Raspberry Pi 4", at: [0, 1.0, 0], n: [0, 1, 0],
      text: "The whole system runs in the box: vision, audio, rules and a local copy of the dashboard. Readings are stored and re-sent if the network drops." },
    { id: "seal", label: "Sealed lid", at: [-1.42, -0.6, 0.47], n: [-1, 0, 0],
      text: "Gasketed cover and cast housing to keep dust and humidity out of an electrical room." },
  ];
  const TOUR = [
    ["NORMAL", "camera", false], ["NORMAL", null, true], ["WATCH", "leds", true],
    ["INTERVENE_NOW", "mic", true], ["INTERVENE_NOW", "leds", false], ["FAULT", "inside", false], ["NORMAL", "mount", false],
  ];

  if (!window.NadhirModel) return;
  const { loadLibrary, createEnclosure, brandInk } = window.NadhirModel;

  loadLibrary().then(start).catch(() => {
    document.body.insertAdjacentHTML("beforeend",
      '<div class="fallback"><div><img src="assets/images/model-poster.webp" alt="NADHIR monitoring box"><p>The 3D viewer could not start on this device.</p></div></div>');
  });

  async function start(T) {
    const canvas = $("scene");
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1, 0.1, 100);

    scene.add(new T.HemisphereLight(0xf2f6ff, 0x55606d, 1.7));
    for (const [p, i, c] of [[[-3, 5, 6], 3.0, 0xffffff], [[5, 2, 4], 1.5, 0xcadff6], [[2, 4, -5], 2.6, 0xc9e5ff]]) {
      const l = new T.DirectionalLight(c, i); l.position.set(...p); scene.add(l);
    }

    // ── the box ──
    const box = createEnclosure(T);
    const ink = new Image(); ink.src = brandInk; await ink.decode();
    const inkTex = new T.Texture(ink); inkTex.colorSpace = T.SRGBColorSpace; inkTex.needsUpdate = true;
    box.traverse((m) => { if (m.userData.brandPrint) { m.material.map = inkTex; m.material.needsUpdate = true; } });
    scene.add(box);

    // Status lights (green / orange / red) and buzzer grille, right of the nameplate.
    const leds = {};
    const bezel = new T.MeshStandardMaterial({ color: 0x101c29, metalness: 0.2, roughness: 0.7 });
    const bezelGeo = new T.CylinderGeometry(0.068, 0.068, 0.03, 24); bezelGeo.rotateX(Math.PI / 2);
    const domeGeo = new T.SphereGeometry(0.048, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2); domeGeo.rotateX(Math.PI / 2);
    [["green", 0x35d06a, 0.45], ["orange", 0xffa21a, 0.62], ["red", 0xff3b2a, 0.79]].forEach(([name, color, x]) => {
      const b = new T.Mesh(bezelGeo, bezel); b.position.set(x, -0.2, 0.655); box.add(b);
      const mat = new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.92 });
      const dome = new T.Mesh(domeGeo, mat); dome.position.set(x, -0.2, 0.668); box.add(dome);
      const glow = new T.PointLight(color, 0, 1.2); glow.position.set(x, -0.2, 0.8); box.add(glow);
      leds[name] = { mat, glow, base: new T.Color(color) };
    });
    const holeMat = new T.MeshStandardMaterial({ color: 0x071321, roughness: 0.9 });
    const holeGeo = new T.CylinderGeometry(0.014, 0.014, 0.01, 10); holeGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 7; i++) { const h = new T.Mesh(holeGeo, holeMat); h.position.set(0.39 + i * 0.07, -0.36, 0.657); box.add(h); }

    // ── installed view: substation panel facing the camera ──
    const site = new T.Group(); site.visible = false; scene.add(site);
    const panelZ = 5.2;
    const steel = new T.MeshStandardMaterial({ color: 0xc9ccc6, metalness: 0.35, roughness: 0.6 });
    const panel = new T.Mesh(new T.BoxGeometry(7.4, 4.6, 0.25), steel); panel.position.set(0, 0.6, panelZ + 0.12); site.add(panel);
    const trim = new T.Mesh(new T.BoxGeometry(7.6, 0.18, 0.4), new T.MeshStandardMaterial({ color: 0x8c9196, metalness: 0.5, roughness: 0.5 }));
    trim.position.set(0, 2.95, panelZ + 0.1); site.add(trim);
    const floor = new T.Mesh(new T.PlaneGeometry(14, 12), new T.MeshStandardMaterial({ color: 0x1b2c40, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, -1.75, 2.6); site.add(floor);
    const pole = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 0.75, 16), new T.MeshStandardMaterial({ color: 0x44576b, metalness: 0.6, roughness: 0.45 }));
    pole.position.set(0, -1.37, -0.1); site.add(pole);
    const foot = new T.Mesh(new T.CylinderGeometry(0.5, 0.55, 0.06, 32), pole.material); foot.position.set(0, -1.72, -0.1); site.add(foot);

    const DIALS = [
      { key: "oil", label: "OIL °C", max: 120, limit: 100, x: 2.3 },
      { key: "winding", label: "WINDING °C", max: 150, limit: 120, x: 0 },
      { key: "pressure", label: "PRESSURE bar", max: 3, limit: 2.5, x: -2.3 },
    ];
    const dials = DIALS.map((d) => {
      const cv = document.createElement("canvas"); cv.width = cv.height = 512;
      const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
      const face = new T.Mesh(new T.CircleGeometry(0.95, 64), new T.MeshStandardMaterial({ map: tex, roughness: 0.4 }));
      face.position.set(d.x, 1.15, panelZ - 0.02); face.rotation.y = Math.PI; site.add(face);
      const ring = new T.Mesh(new T.TorusGeometry(0.98, 0.07, 12, 64), new T.MeshStandardMaterial({ color: 0x333a40, metalness: 0.7, roughness: 0.35 }));
      ring.position.copy(face.position); site.add(ring);
      return { ...d, cv, tex, value: 0, target: 0 };
    });
    function drawDial(d) {
      const g = d.cv.getContext("2d"), c = 256, r = 236;
      const ang = (f) => ((225 - 270 * f) * Math.PI) / 180;
      g.fillStyle = "#fafafa"; g.fillRect(0, 0, 512, 512);
      g.lineWidth = 16; g.strokeStyle = "#d2402f"; g.beginPath();
      g.arc(c, c, r - 22, -ang(d.limit / d.max), -ang(1)); g.stroke();
      g.fillStyle = "#141414"; g.strokeStyle = "#141414"; g.textAlign = "center"; g.font = "700 34px Arial";
      for (let i = 0; i <= 30; i++) {
        const f = i / 30, a = ang(f), major = i % 5 === 0;
        g.lineWidth = major ? 6 : 3; g.beginPath();
        g.moveTo(c + (r - 12) * Math.cos(a), c - (r - 12) * Math.sin(a));
        g.lineTo(c + (r - (major ? 50 : 32)) * Math.cos(a), c - (r - (major ? 50 : 32)) * Math.sin(a)); g.stroke();
        if (major) g.fillText(d.max <= 5 ? (f * d.max).toFixed(1) : Math.round(f * d.max), c + (r - 86) * Math.cos(a), c - (r - 86) * Math.sin(a) + 12);
      }
      g.font = "600 28px Arial"; g.fillStyle = "#333"; g.fillText(d.label, c, c + 120);
      const a = ang(Math.min(1.02, d.value / d.max));
      g.strokeStyle = "#c81e1e"; g.lineWidth = 10; g.lineCap = "round"; g.beginPath();
      g.moveTo(c, c); g.lineTo(c + (r - 40) * Math.cos(a), c - (r - 40) * Math.sin(a)); g.stroke();
      g.fillStyle = "#1e1e1e"; g.beginPath(); g.arc(c, c, 20, 0, 7); g.fill();
      d.tex.needsUpdate = true;
    }
    const lamps = {};
    [["red", 0xff2a1a, 0.9], ["orange", 0xff9a12, 0], ["green", 0x2bdc4a, -0.9]].forEach(([name, color, x]) => {
      const mat = new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, roughness: 0.3 });
      const m = new T.Mesh(new T.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
      m.rotation.x = -Math.PI / 2; m.position.set(x, -0.75, panelZ - 0.01); site.add(m);
      const rim = new T.Mesh(new T.TorusGeometry(0.22, 0.045, 10, 32), new T.MeshStandardMaterial({ color: 0x2c2c2c }));
      rim.position.set(x, -0.75, panelZ - 0.01); site.add(rim);
      lamps[name] = { mat, base: new T.Color(color) };
    });
    // Field of view of the camera: a soft cone from the lens to the panel.
    const lens = new T.Vector3(-0.49, 0.15, 0.95), aim = new T.Vector3(0, 0.6, panelZ);
    const len = lens.distanceTo(aim);
    const coneGeo = new T.ConeGeometry(3.4, len, 48, 1, true); coneGeo.translate(0, -len / 2, 0);
    const cone = new T.Mesh(coneGeo, new T.MeshBasicMaterial({ color: 0x6ea9d9, transparent: true, opacity: 0.07, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending }));
    cone.position.copy(lens); cone.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), aim.clone().sub(lens).normalize());
    site.add(cone);

    // ── camera and controls ──
    const views = {
      box: { pos: [4.6, 2.5, 7.2], target: [0, 0, 0] },
      site: { pos: [7.5, 5.8, -8.5], target: [0, 0.3, 2.8] },
    };
    const orbit = new T.OrbitControls(camera, canvas);
    orbit.enablePan = false; orbit.enableDamping = true; orbit.dampingFactor = 0.08;
    orbit.minDistance = 4; orbit.maxDistance = 24; orbit.autoRotateSpeed = 0.9;
    orbit.autoRotate = !reduced;
    let fly = null;
    function goTo(name, instant) {
      const v = views[name];
      const to = { pos: new T.Vector3(...v.pos), target: new T.Vector3(...v.target) };
      if (instant || reduced) { camera.position.copy(to.pos); orbit.target.copy(to.target); orbit.update(); fly = null; return; }
      fly = { from: { pos: camera.position.clone(), target: orbit.target.clone() }, to, t0: performance.now() };
    }
    goTo("box", true);

    // ── state ──
    let current = "NORMAL";
    function setState(name) {
      current = name;
      const s = STATES[name];
      document.querySelectorAll("[data-state]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.state === name)));
      $("story").innerHTML = `<b>${s.title}</b><span>${s.text}</span>`;
      dials[0].target = s.oil; dials[1].target = s.winding; dials[2].target = s.pressure;
    }
    function lights(t) {
      const blink = Math.floor(t / 450) % 2 === 0;
      const on = {
        green: current === "NORMAL",
        orange: current === "WATCH" || (current === "FAULT" && t % 2000 < 160),
        red: current === "INTERVENE_NOW" && blink,
      };
      for (const [k, l] of Object.entries(leds)) {
        l.mat.emissiveIntensity = on[k] ? 2.4 : 0;
        l.mat.color.copy(l.base).multiplyScalar(on[k] ? 1 : 0.22);
        l.glow.intensity = on[k] ? 1.6 : 0;
      }
      const s = STATES[current];
      for (const [k, l] of Object.entries(lamps)) {
        const lit = k === "green" ? !s.lamp : s.lamp === k;
        l.mat.emissiveIntensity = lit ? 1.8 : 0;
        l.mat.color.copy(l.base).multiplyScalar(lit ? 1 : 0.25);
      }
    }

    // ── hotspots ──
    const host = $("hotspots");
    const spots = PARTS.map((p) => {
      const b = document.createElement("button");
      b.className = "hotspot"; b.type = "button"; b.setAttribute("aria-expanded", "false");
      b.innerHTML = `<span class="dot"></span><span class="lbl">${p.label}</span>`;
      b.addEventListener("click", () => openPart(p.id));
      host.appendChild(b);
      return { ...p, el: b, v: new T.Vector3(...p.at), n: new T.Vector3(...p.n) };
    });
    function openPart(id) {
      const p = PARTS.find((x) => x.id === id);
      spots.forEach((s) => s.el.setAttribute("aria-expanded", String(s.id === id)));
      if (!p) { $("detail").hidden = true; return; }
      $("d-title").textContent = p.label; $("d-text").textContent = p.text; $("detail").hidden = false;
    }
    $("close").addEventListener("click", () => openPart(null));
    const tmp = new T.Vector3(), toCam = new T.Vector3();
    function placeSpots() {
      const w = innerWidth, h = innerHeight;
      for (const s of spots) {
        toCam.copy(camera.position).sub(s.v).normalize();
        const facing = s.n.dot(toCam) > 0.12;
        tmp.copy(s.v).project(camera);
        s.el.classList.toggle("behind", !facing || tmp.z > 1);
        s.el.style.transform = `translate(${((tmp.x + 1) / 2) * w - 9}px, ${((1 - tmp.y) / 2) * h - 9}px)`;
      }
    }

    // ── UI ──
    document.querySelectorAll("[data-state]").forEach((b) => b.addEventListener("click", () => { stopTour(); setState(b.dataset.state); }));
    const installedBtn = $("installed"), spinBtn = $("spin");
    function setInstalled(on) {
      site.visible = on; installedBtn.setAttribute("aria-pressed", String(on));
      goTo(on ? "site" : "box");
    }
    installedBtn.addEventListener("click", () => { stopTour(); setInstalled(!site.visible); });
    function setSpin(on) { orbit.autoRotate = on; spinBtn.setAttribute("aria-pressed", String(on)); }
    spinBtn.addEventListener("click", () => setSpin(!orbit.autoRotate));
    $("reset").addEventListener("click", () => { stopTour(); goTo(site.visible ? "site" : "box"); });
    $("full").addEventListener("click", () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
    addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      if (k === "i") installedBtn.click(); else if (k === "a") spinBtn.click(); else if (k === "r") $("reset").click();
      else if (k === "f") $("full").click(); else if (k === "t") $("tour").click(); else if (k === "escape") openPart(null);
      else if ("1234".includes(k) && k) { stopTour(); setState(Object.keys(STATES)[+k - 1]); }
    });
    // Visitors touch it, then walk away: resume auto-rotate after 25 s without interaction.
    let idle;
    orbit.addEventListener("start", () => { fly = null; clearTimeout(idle); if (!reduced) orbit.autoRotate = false; });
    orbit.addEventListener("end", () => { clearTimeout(idle); idle = setTimeout(() => setSpin(!reduced), 25000); });

    // Tour: 7 steps × 7 s, loops for the booth (attract mode).
    let tour = null;
    const STEP_MS = 7000;
    function stopTour() { if (!tour) return; clearInterval(tour.timer); tour = null; $("tour").textContent = "▶ Play tour"; $("bar").style.width = "0"; }
    function step(i) {
      const [state, part, installed] = TOUR[i % TOUR.length];
      setState(state); if (site.visible !== installed) setInstalled(installed); openPart(part);
      tour.i = i; tour.t0 = performance.now();
    }
    $("tour").addEventListener("click", () => {
      if (tour) { stopTour(); return; }
      tour = { i: 0, t0: 0 }; $("tour").textContent = "■ Stop tour"; step(0);
      tour.timer = setInterval(() => step(tour.i + 1), STEP_MS);
    });

    // ── loop ──
    function resize() {
      renderer.setSize(innerWidth, innerHeight, false);
      camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    }
    addEventListener("resize", resize); resize();
    setState("NORMAL");
    const ease = (x) => 1 - Math.pow(1 - x, 3);
    function frame(t) {
      requestAnimationFrame(frame);
      if (document.hidden) return;
      if (fly) {
        const f = Math.min(1, (t - fly.t0) / 1400), e = ease(f);
        camera.position.lerpVectors(fly.from.pos, fly.to.pos, e);
        orbit.target.lerpVectors(fly.from.target, fly.to.target, e);
        if (f >= 1) fly = null;
      }
      orbit.update();
      for (const d of dials) {
        const jitter = current === "NORMAL" ? 0 : Math.sin(t / 300 + d.x) * d.max * 0.002;
        const next = d.value + (d.target - d.value) * 0.04 + jitter;
        if (Math.abs(next - d.value) > d.max * 0.0005 || !d.drawn) { d.value = next; d.drawn = true; drawDial(d); }
      }
      lights(t);
      if (tour) $("bar").style.width = `${Math.min(100, ((t - tour.t0) / STEP_MS) * 100)}%`;
      renderer.render(scene, camera);
      placeSpots();
    }
    requestAnimationFrame(frame);
    if (new URLSearchParams(location.search).has("tour")) $("tour").click();   // prototype.html?tour → attract mode
  }
})();

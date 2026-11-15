/*
  grasp-widget.js — a Shadow Hand grasping objects, simulated live in the browser.
  Physics: MuJoCo 4 (official WebAssembly build, Apache-2.0).
  Rendering: three.js (MIT), meshes built straight from the compiled MuJoCo model.

  Click an object to grasp it, click the table to put it down, drag to turn the view.
  When nobody is interacting, the hand keeps picking things up on its own.
*/
import * as THREE from './three.min.js';
import { GraspSim, OBJECTS, TABLE } from './grasp-core.js';

const MESHES = ['forearm_0', 'forearm_1', 'forearm_collision', 'wrist', 'palm', 'f_knuckle', 'f_proximal',
  'f_middle', 'f_distal_pst', 'lf_metacarpal', 'th_proximal', 'th_middle', 'th_distal_pst'];

const IDLE_AFTER = 7.0;                                       // s after the visitor's last action before the demo resumes

async function fetchBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return new Uint8Array(await r.arrayBuffer());
}

export async function mountGraspWidget(host, opts = {}) {
  const base = new URL('./', import.meta.url);
  const say = opts.onStatus || (() => {});
  say('loading');

  // ---------------- load engine + model files in parallel ----------------
  const sceneFiles = ['grasp_scene.xml', 'right_hand.xml'];
  const [mjModule, xmls, meshes] = await Promise.all([
    import(new URL('mujoco/mujoco.js', base).href),
    Promise.all(sceneFiles.map((f) => fetchBytes(new URL('shadow_hand/' + f, base)))),
    Promise.all(MESHES.map((m) => fetchBytes(new URL('shadow_hand/assets/' + m + '.obj', base))))
  ]);
  const mujoco = await mjModule.default();
  const FS = mujoco.FS;
  try { FS.mkdir('/scene'); FS.mkdir('/scene/assets'); } catch (e) { /* already there */ }
  sceneFiles.forEach((f, i) => FS.writeFile('/scene/' + f, xmls[i]));
  MESHES.forEach((m, i) => FS.writeFile('/scene/assets/' + m + '.obj', meshes[i]));

  const model = mujoco.MjModel.from_xml_path('/scene/grasp_scene.xml');
  const data = new mujoco.MjData(model);
  const sim = new GraspSim(mujoco, model, data, opts.params);
  sim.step(0.4);   // let everything settle

  // ---------------- three.js scene ----------------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = 1;   // THREE.PCFShadowMap (r187 folded PCFSoftShadowMap into it; the slim bundle does not export the name)
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'pan-y';
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 10);
  camera.up.set(0, 0, 1);   // MuJoCo is z-up
  const view = Object.assign({ azim: -1.0, elev: 0.38, dist: 0.88, tx: 0.31, ty: -0.01, tz: 0.085 }, opts.view);
  function placeCamera() {
    const ce = Math.cos(view.elev);
    camera.position.set(view.tx + view.dist * ce * Math.cos(view.azim), view.ty + view.dist * ce * Math.sin(view.azim), view.tz + view.dist * Math.sin(view.elev));
    camera.lookAt(view.tx, view.ty, view.tz);
  }

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfd3d8, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(0.15, -0.45, 1.2);
  sun.target.position.set(0.32, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -0.45, right: 0.45, top: 0.45, bottom: -0.45, near: 0.3, far: 2.2 });
  scene.add(sun, sun.target);

  const T = mujoco.mjtGeom;
  const geomType = (name) => T[name].value;
  const objGeoms = new Map(OBJECTS.map((o) => [mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_GEOM.value, o.name), o.name]));
  const tableGeom = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_GEOM.value, 'table');

  function meshGeometry(id) {
    const va = model.mesh_vertadr[id], vn = model.mesh_vertnum[id];
    const fa = model.mesh_faceadr[id], fn = model.mesh_facenum[id];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(model.mesh_vert.subarray(3 * va, 3 * (va + vn))), 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(model.mesh_face.subarray(3 * fa, 3 * (fa + fn))), 1));
    geo.computeVertexNormals();
    return geo;
  }

  const drawn = [];        // { g, mesh }
  const pickables = [];    // object meshes for raycasting
  for (let g = 0; g < model.ngeom; g++) {
    const group = model.geom_group[g];
    if (group === 3) continue;                       // collision-only geoms of the hand
    const type = model.geom_type[g];
    const s = model.geom_size.subarray(3 * g, 3 * g + 3);
    let geo = null;
    if (type === geomType('mjGEOM_SPHERE')) geo = new THREE.SphereGeometry(s[0], 48, 32);
    else if (type === geomType('mjGEOM_CAPSULE')) { geo = new THREE.CapsuleGeometry(s[0], 2 * s[1], 8, 24); geo.rotateX(Math.PI / 2); }
    else if (type === geomType('mjGEOM_CYLINDER')) { geo = new THREE.CylinderGeometry(s[0], s[0], 2 * s[1], 48); geo.rotateX(Math.PI / 2); }
    else if (type === geomType('mjGEOM_BOX')) geo = new THREE.BoxGeometry(2 * s[0], 2 * s[1], 2 * s[2]);
    else if (type === geomType('mjGEOM_MESH')) geo = meshGeometry(model.geom_dataid[g]);
    if (!geo) continue;
    const matId = model.geom_matid[g];
    const rgba = matId >= 0 ? model.mat_rgba.subarray(4 * matId, 4 * matId + 4) : model.geom_rgba.subarray(4 * g, 4 * g + 4);
    const isObject = objGeoms.has(g), isTable = g === tableGeom;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(rgba[0], rgba[1], rgba[2], THREE.SRGBColorSpace),
      roughness: isObject ? 0.45 : isTable ? 0.9 : 0.55,
      metalness: 0.0
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = !isTable;
    mesh.receiveShadow = isTable;
    scene.add(mesh);
    drawn.push({ g, mesh });
    if (isObject) { mesh.userData.object = objGeoms.get(g); pickables.push(mesh); }
  }

  function syncMeshes() {
    const xp = data.geom_xpos, xm = data.geom_xmat;
    for (let i = 0; i < drawn.length; i++) {
      const g = drawn[i].g, p = 3 * g, r = 9 * g, m = drawn[i].mesh;
      m.matrix.set(xm[r], xm[r + 1], xm[r + 2], xp[p], xm[r + 3], xm[r + 4], xm[r + 5], xp[p + 1], xm[r + 6], xm[r + 7], xm[r + 8], xp[p + 2], 0, 0, 0, 1);
      m.matrixWorldNeedsUpdate = true;
    }
  }

  // ---------------- interaction ----------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tablePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3();
  let lastInput = -1e9, hovered = null, dragging = null, clock = 0;
  const inTable = (x, y) => x > TABLE.x0 && x < TABLE.x1 && y > TABLE.y0 && y < TABLE.y1;
  const onTableTop = (x, y) => x > 0.02 && x < 0.62 && y > -0.24 && y < 0.24;   // the table geom's top face

  function pointerRay(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function pickObject() { const h = ray.intersectObjects(pickables, false)[0]; return h ? h.object.userData.object : null; }
  function tablePoint() { return ray.ray.intersectPlane(tablePlane, hit) ? hit : null; }
  function setHover(name) {
    if (hovered === name) return;
    for (const m of pickables) m.material.emissive.setHex(m.userData.object === name ? 0x333333 : 0x000000);
    hovered = name;
  }
  function updateCursor() {
    const other = hovered && !(sim.holding && sim.holding.name === hovered);
    canvas.style.cursor = dragging && dragging.moved ? 'grabbing' : other ? 'pointer' : sim.holding ? 'crosshair' : 'grab';
  }

  canvas.addEventListener('pointerdown', (e) => {
    dragging = { x: e.clientX, y: e.clientY, azim: view.azim, elev: view.elev, moved: false, id: e.pointerId };
    lastInput = clock;
  });
  window.addEventListener('pointermove', (e) => {
    if (dragging && e.pointerId === dragging.id) {
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      if (!dragging.moved && Math.hypot(dx, dy) > 6) { dragging.moved = true; try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      if (dragging.moved) {
        view.azim = dragging.azim - dx * 0.008;
        view.elev = Math.max(0.12, Math.min(1.25, dragging.elev + dy * 0.005));
        placeCamera();
      }
      lastInput = clock;
      updateCursor();
      return;
    }
    if (e.target !== canvas || e.pointerType !== 'mouse') return;
    lastInput = clock;
    pointerRay(e);
    const pick = pickObject();
    setHover(sim.holding && sim.holding.name === pick ? null : pick);
    // between actions, the hand follows the pointer over the table
    if (!sim.task) {
      const p = tablePoint();
      if (p && inTable(p.x, p.y)) {
        const z = sim.holding ? 2 * sim.holding.half + 0.11 : 0.13;
        sim.moveTo(p.x, p.y, z);
      }
    }
    updateCursor();
  });
  window.addEventListener('pointerup', (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const wasDrag = dragging.moved;
    dragging = null;
    lastInput = clock;
    if (wasDrag) { updateCursor(); return; }
    pointerRay(e);
    const name = pickObject();
    if (name && !(sim.holding && sim.holding.name === name)) pending = { kind: 'grasp', name };
    else {   // put it down where clicked, or at the nearest spot clear of the other objects
      const p = tablePoint();
      if (p && onTableTop(p.x, p.y)) pending = { kind: 'place', x: p.x, y: p.y };
    }
    runPending();
    updateCursor();
  });
  canvas.addEventListener('pointerleave', () => setHover(null));

  // A click is never lost while the hand is busy: it takes over a reach that has not touched
  // anything yet, re-routes an object being carried, or waits until the hand is free (putting
  // down whatever it holds first, if the click was on another object).
  let pending = null, userBusy = false;   // userBusy: the hand is doing what the visitor asked
  function runPending() {
    if (!pending) return;
    userBusy = true;
    const c = pending, T = sim.task;
    if (c.kind === 'grasp') {
      if (T && T.kind === 'grasp' && T.obj.name === c.name) { pending = null; return; }
      if (T && !sim.cancelReach()) return;
      if (sim.holding) { const p = sim.objPos(sim.holding), [x, y] = sim.freeSpotNear(p[0], p[1], sim.holding); sim.placeAt(x, y); return; }
      sim.graspObject(c.name); pending = null;
    } else {
      if (T && T.kind === 'place' && T.phase === 'carry') { const [x, y] = sim.freeSpotNear(c.x, c.y, sim.holding); sim.retarget(x, y); pending = null; return; }
      if (T) return;
      if (sim.holding) { const [x, y] = sim.freeSpotNear(c.x, c.y, sim.holding); sim.placeAt(x, y); }
      pending = null;
    }
  }

  // ---------------- autonomous demo ----------------
  let waitUntil = 1.0, lastObj = null;
  function autoplay() {
    if (pending || sim.task || clock < waitUntil || clock - lastInput < IDLE_AFTER) return;
    if (sim.holding) {
      const [x, y] = sim.randomFreeSpot(sim.holding);
      sim.placeAt(x, y);
    } else {
      const choices = sim.objects.filter((o) => o !== lastObj && inTable(sim.objPos(o)[0], sim.objPos(o)[1]));
      const o = choices[Math.floor(Math.random() * choices.length)] || sim.objects[0];
      lastObj = o;
      sim.graspObject(o.name);
    }
    waitUntil = clock + 1.2;
  }
  // ---------------- loop ----------------
  let running = false, visible = true, raf = 0, last = 0;
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function frame(t) {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
    last = t;
    clock += dt;
    runPending();
    if (pending || userBusy) { lastInput = clock; if (!pending && !sim.task) userBusy = false; }   // idle time counts from when it is done
    autoplay();
    sim.tidy(dt);   // put back objects pushed off the table or knocked over
    sim.step(dt);
    if (sim.task === null && !sim.holding && hovered && dragging === null) updateCursor();
    syncMeshes();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  function start() { if (running || !visible || document.hidden) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }

  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(host);
  if ('IntersectionObserver' in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) start(); else stop(); }).observe(host);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  resize();
  placeCamera();
  syncMeshes();
  renderer.render(scene, camera);
  start();
  say('ready');

  const api = { sim, mujoco, model, data, renderer, scene, camera, view, placeCamera, start, stop,
    renderOnce() { syncMeshes(); renderer.render(scene, camera); } };
  if (opts.debug) window.__grasp = api;
  return api;
}

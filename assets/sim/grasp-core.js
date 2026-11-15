/*
  grasp-core.js — scripted dexterous grasping with the Shadow Hand in MuJoCo.
  No rendering and no DOM, so the same code runs in the browser and in Node tests.

  The forearm is a free body, pulled along by a weld to an invisible mocap target that we move
  on a smoothed path. (A mocap body moved directly would have no velocity, so its friction could
  not carry anything; through the weld the hand has real velocity.) The fingers are simulated and
  driven by the hand's own position actuators, and objects are held by contact forces only. The
  grasp is a top-down power grasp: the palm comes down on the object, the fingers wrap its front
  and the thumb closes in behind it.

  Closing is contact-aware, like a real robot hand: each digit (thumb, index, middle, ring,
  little) advances on its own and stops as soon as it is resisted (its actuators lag their
  targets), so the first finger to touch does not shove the object away. Once every digit
  is either touching or fully closed, all of them squeeze together.

  Before each grasp or placement the hand picks its heading (a turn about the vertical) so that
  its footprint keeps clear of the other objects, and it travels high enough to pass over them.
*/

const ACTUATED = ['WRJ2', 'WRJ1', 'THJ5', 'THJ4', 'THJ3', 'THJ2', 'THJ1', 'FFJ4', 'FFJ3', 'FFJ0', 'MFJ4', 'MFJ3', 'MFJ0',
  'RFJ4', 'RFJ3', 'RFJ0', 'LFJ5', 'LFJ4', 'LFJ3', 'LFJ0'];
const GROUPS = {
  TH: ['THJ5', 'THJ4', 'THJ3', 'THJ2', 'THJ1'],
  FF: ['FFJ4', 'FFJ3', 'FFJ0'], MF: ['MFJ4', 'MFJ3', 'MFJ0'], RF: ['RFJ4', 'RFJ3', 'RFJ0'], LF: ['LFJ5', 'LFJ4', 'LFJ3', 'LFJ0']
};
const SENSE = { TH: ['THJ5', 'THJ4', 'THJ2', 'THJ1'], FF: ['FFJ3', 'FFJ0'], MF: ['MFJ3', 'MFJ0'], RF: ['RFJ3', 'RFJ0'], LF: ['LFJ3', 'LFJ0'] };

export const DEFAULTS = {
  pitch: 0.08,              // rad, forearm tilted fingers-down from horizontal
  yaw: 0.0,                 // rad, default heading of the hand about the vertical
  wrist: -0.1,              // WRJ1 (wrist flexion), held constant
  palmSurf: 0.012,          // m from the palm frame origin to the palm's front surface
  gap: 0.0,                 // m between the palm surface and the top of the object
  cx: 0.005,                // m, object centre toward the thumb side (palm frame x)
  cz: 0.080,                // m, object centre along the palm from the wrist (palm frame z)
  thOpen: [0.3, 0.25, 0.0, 0.0, 0.0],      // THJ5..THJ1 before closing
  thGrasp: [-0.2, 1.222, 0.209, 0.698, 1.5],   // THJ5..THJ1 closed
  fOpen: [-0.1, 0.1],       // finger J3 (knuckle) and J0 (middle + distal) before closing
  fGrasp: [1.2, 2.2],       // ... closed
  cup: 0.3,                 // LFJ5 when closed: cups the palm so the object cannot slip out behind
  squeeze: 0.5,             // rad of extra flexion past the contact pose, applied by all digits together
  squeezeTime: 0.4,         // s to ramp the squeeze in
  thumbDelay: 0.0,          // s after closing starts before the thumb moves
  fingerDelay: 0.0,         // s after closing starts before the fingers move
  blockErr: 0.2,            // rad of tracking error that means "this digit is touching something"
  speed: 0.25,              // max hand speed, m/s
  gain: 40,                 // stiffness of the hand's motion toward its goal
  closeTime: 1.0,           // s for a free digit to close fully
  openTime: 0.5,            // s to open
  approach: 0.07,           // m above the grasp height before descending
  lift: 0.075,              // m to lift after grasping
  clearance: 0.003,         // m kept between the hand and the table
  travelClear: 0.02,        // m kept between the hand (or what it holds) and other objects when travelling
  yawRange: 1.2,            // rad, the hand may turn this far either way from its default heading
  yawRate: 1.2,             // rad/s
  placeSep: 0.13            // m between object centres when choosing where to put things
};

export const OBJECTS = [            // half: half height; r: horizontal radius (corners for the block)
  { name: 'ball', half: 0.033, r: 0.033 },
  { name: 'block', half: 0.035, r: 0.036, upright: true, faces: Math.PI / 2 },   // faces: symmetry of its sides
  { name: 'can', half: 0.045, r: 0.026, upright: true }
];
export const TABLE = { x0: 0.12, x1: 0.52, y0: -0.19, y1: 0.19 };   // where objects may be placed

const CELL = 0.01;                  // footprint grid, m

// cup: LFJ5, the little finger's metacarpal joint, which cups the palm around the object
function pose(th, f, wrist, spread, cup) {
  return {
    WRJ2: 0, WRJ1: wrist,
    THJ5: th[0], THJ4: th[1], THJ3: th[2], THJ2: th[3], THJ1: th[4],
    FFJ4: -0.10 * spread, FFJ3: f[0], FFJ0: f[1],
    MFJ4: 0, MFJ3: f[0], MFJ0: f[1],
    RFJ4: -0.05 * spread, RFJ3: f[0], RFJ0: f[1],
    LFJ5: cup, LFJ4: -0.10 * spread, LFJ3: f[0], LFJ0: f[1]
  };
}

function quatMul(a, b) {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]
  ];
}
const quatAxis = (ax, ay, az, ang) => [Math.cos(ang / 2), ax * Math.sin(ang / 2), ay * Math.sin(ang / 2), az * Math.sin(ang / 2)];
const rotZ = (v, a) => [Math.cos(a) * v[0] - Math.sin(a) * v[1], Math.sin(a) * v[0] + Math.cos(a) * v[1], v[2]];

export class GraspSim {
  constructor(mujoco, model, data, opts = {}) {
    this.mj = mujoco; this.m = model; this.d = data;
    const P = this.params = Object.assign({}, DEFAULTS, opts);

    const id = (type, name) => mujoco.mj_name2id(model, mujoco.mjtObj[type].value, name);
    this.mocap = model.body_mocapid[id('mjOBJ_BODY', 'rh_target')];
    const root = id('mjOBJ_JOINT', 'rh_root');
    this.rootQ = model.jnt_qposadr[root]; this.rootV = model.jnt_dofadr[root];
    this.palm = id('mjOBJ_BODY', 'rh_palm');
    this.act = {};
    for (const a of ACTUATED) this.act[a] = id('mjOBJ_ACTUATOR', 'rh_A_' + a);
    this.objects = OBJECTS.map((o) => {
      const body = id('mjOBJ_BODY', o.name);
      const jnt = model.body_jntadr[body];
      return Object.assign({}, o, { body, geom: model.body_geomadr[body], qadr: model.jnt_qposadr[jnt], vadr: model.jnt_dofadr[jnt], home: null, outFor: 0 });
    });
    for (const o of this.objects) o.home = Array.from(data.qpos.subarray(o.qadr, o.qadr + 7));

    this.poses = { open: pose(P.thOpen, P.fOpen, P.wrist, 1, 0.1), grasp: pose(P.thGrasp, P.fGrasp, P.wrist, 0.3, P.cup) };
    this.squeeze = P.squeeze;
    this.yaw = 0; this.yawGoal = 0; this.turning = false;   // heading, relative to P.yaw
    this.quat = this.quatAt(0);
    this.measureHand();

    // per-digit closing state: progress k (0 = open pose, 1 = closed pose), and whether it is touching
    this.gs = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, { k: 0, blocked: false }]));
    this.sq = 0;                             // squeeze level, 0..1
    this.closing = false; this.tClose = 0;
    this.close = 0;                          // summary of the hand state, for display
    this.pos = [0.10, 0.0, 0.24];            // mocap target position, smoothed
    this.goal = this.pos.slice();
    this.vel = [0, 0, 0];
    this.task = null; this.holding = null; this.lastResult = null;
    this.writeMocap(); this.writeCtrl(); this.placeRoot();
    mujoco.mj_forward(model, data);
  }

  // palm down, fingers along +x, pitched down about y, then turned about z
  quatAt(yaw) { return quatMul(quatAxis(0, 0, 1, this.params.yaw + yaw), quatMul(quatAxis(0, 1, 0, Math.PI / 2 + this.params.pitch), [1, 0, 0, 0])); }

  // put the forearm exactly on the mocap target, at rest
  placeRoot() {
    const d = this.d;
    d.qpos.set(this.pos, this.rootQ); d.qpos.set(this.quat, this.rootQ + 3);
    for (let i = 0; i < 6; i++) d.qvel[this.rootV + i] = 0;
  }

  // ---------- hand geometry (kinematics only, done once, at the default heading) ----------
  measureHand() {
    const { mj, m, d } = this;
    const save = Array.from(d.qpos), ctrl = Array.from(d.ctrl);
    d.mocap_pos.set([0, 0, 0], 3 * this.mocap);
    d.mocap_quat.set(this.quat, 4 * this.mocap);
    d.qpos.set([0, 0, 0], this.rootQ); d.qpos.set(this.quat, this.rootQ + 3);
    const setJ = (name, v) => { const j = mj.mj_name2id(m, mj.mjtObj.mjOBJ_JOINT.value, 'rh_' + name); if (j >= 0) d.qpos[m.jnt_qposadr[j]] = v; };
    const apply = (po) => {
      for (const a of ACTUATED) {
        if (a.endsWith('J0')) { const f = a.slice(0, 2); setJ(f + 'J2', po[a] * 0.6); setJ(f + 'J1', po[a] * 0.4); } else setJ(a, po[a]);
      }
      mj.mj_forward(m, d);
    };
    const hand = [];
    for (let g = 0; g < m.ngeom; g++) if (m.geom_group[g] === 3) hand.push(g);   // hand collision geoms
    const lowest = () => { let low = Infinity; for (const g of hand) low = Math.min(low, this.geomLowest(g)); return low; };
    const blend = (a, b, u) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * u]));
    apply(this.poses.open);
    this.palmR = Array.from(d.xmat.subarray(9 * this.palm, 9 * this.palm + 9));
    this.palmP = Array.from(d.xpos.subarray(3 * this.palm, 3 * this.palm + 3));
    this.low = lowest();                     // default open hand, relative to the mocap origin
    this.lowFor = {};
    for (const o of this.objects) {          // over the whole closing motion for this object
      const po = this.openPose(o), pg = this.graspPose(o);
      let low = Infinity;
      for (const u of [0, 0.25, 0.5, 0.75, 1]) { apply(blend(po, pg, u)); low = Math.min(low, lowest()); }
      this.lowFor[o.name] = low;
    }
    // footprint: for every 1 cm column under the hand, the lowest point of the hand in it,
    // over the open pose and the closing motion
    const cells = new Map();
    const mark = (x, y, z, rad) => {
      const n = Math.ceil(rad / CELL);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        const cx = Math.round(x / CELL) + i, cy = Math.round(y / CELL) + j;
        if (n && Math.hypot(cx * CELL - x, cy * CELL - y) > rad + 0.5 * CELL) continue;
        const key = cx * 4096 + cy, zz = z - rad, old = cells.get(key);
        if (old === undefined || zz < old) cells.set(key, zz);
      }
    };
    const T = mj.mjtGeom;
    for (const u of [0, 0.5, 1]) {
      apply(blend(this.poses.open, this.poses.grasp, u));
      for (const g of hand) {
        const c = d.geom_xpos.subarray(3 * g, 3 * g + 3), R = d.geom_xmat.subarray(9 * g, 9 * g + 9), s = m.geom_size.subarray(3 * g, 3 * g + 3);
        const at = (lx, ly, lz) => [c[0] + R[0] * lx + R[1] * ly + R[2] * lz, c[1] + R[3] * lx + R[4] * ly + R[5] * lz, c[2] + R[6] * lx + R[7] * ly + R[8] * lz];
        const t = m.geom_type[g];
        if (t === T.mjGEOM_MESH.value) {
          const id = m.geom_dataid[g], va = m.mesh_vertadr[id], vn = m.mesh_vertnum[id], v = m.mesh_vert;
          for (let i = va; i < va + vn; i++) { const p = at(v[3 * i], v[3 * i + 1], v[3 * i + 2]); mark(p[0], p[1], p[2], 0); }
        } else if (t === T.mjGEOM_BOX.value) {
          for (let k = 0; k < 27; k++) { const p = at(s[0] * ((k % 3) - 1), s[1] * ((Math.floor(k / 3) % 3) - 1), s[2] * (Math.floor(k / 9) - 1)); mark(p[0], p[1], p[2], 0); }
        } else if (t === T.mjGEOM_CAPSULE.value || t === T.mjGEOM_CYLINDER.value) {
          for (let k = -2; k <= 2; k++) { const p = at(0, 0, s[1] * k / 2); mark(p[0], p[1], p[2], s[0]); }
        } else mark(c[0], c[1], c[2], t === T.mjGEOM_SPHERE.value ? s[0] : m.geom_rbound[g]);
      }
    }
    this.foot = [];
    for (const [key, z] of cells) { const cx = Math.round(key / 4096), cy = key - cx * 4096; this.foot.push(cx * CELL, cy * CELL, z); }
    d.qpos.set(save); d.ctrl.set(ctrl);
    mj.mj_forward(m, d);
  }

  // exact lowest world z of a geom in the current pose
  geomLowest(g) {
    const { mj, m, d } = this, T = mj.mjtGeom;
    const zc = d.geom_xpos[3 * g + 2], R = d.geom_xmat.subarray(9 * g, 9 * g + 9), s = m.geom_size.subarray(3 * g, 3 * g + 3);
    const t = m.geom_type[g];
    if (t === T.mjGEOM_SPHERE.value) return zc - s[0];
    if (t === T.mjGEOM_CAPSULE.value) return zc - Math.abs(R[8]) * s[1] - s[0];
    if (t === T.mjGEOM_CYLINDER.value) return zc - Math.abs(R[8]) * s[1] - s[0] * Math.sqrt(Math.max(0, 1 - R[8] * R[8]));
    if (t === T.mjGEOM_BOX.value) return zc - Math.abs(R[6]) * s[0] - Math.abs(R[7]) * s[1] - Math.abs(R[8]) * s[2];
    if (t === T.mjGEOM_MESH.value) {
      const id = m.geom_dataid[g], va = m.mesh_vertadr[id], vn = m.mesh_vertnum[id], v = m.mesh_vert;
      let z = Infinity;
      for (let i = va; i < va + vn; i++) z = Math.min(z, zc + R[6] * v[3 * i] + R[7] * v[3 * i + 1] + R[8] * v[3 * i + 2]);
      return z;
    }
    return zc - m.geom_rbound[g];
  }

  // parameters for grasping object `o`: shared ones plus optional per-object overrides
  objParams(o) { return o && this.params.per && this.params.per[o.name] ? Object.assign({}, this.params, this.params.per[o.name]) : this.params; }
  openPose(o) { const op = this.objParams(o); return pose(op.thOpen, op.fOpen, this.params.wrist, 1, 0.1); }
  graspPose(o) { const op = this.objParams(o); return pose(op.thGrasp, op.fGrasp, this.params.wrist, 0.3, op.cup); }

  // world vector from the mocap origin to where object `o`'s centre should be when grasped
  graspOffset(o, yaw = this.yaw) {
    const P = this.objParams(o), R = this.palmR, half = o ? o.half : 0.033;
    const c = [P.cx, -(P.palmSurf + half + P.gap), P.cz];
    return rotZ([0, 1, 2].map((i) => this.palmP[i] + R[3 * i] * c[0] + R[3 * i + 1] * c[1] + R[3 * i + 2] * c[2]), yaw);
  }
  // lowest mocap height that keeps the hand off the table (while grasping `o`, if given)
  minMocapZ(o) { return -(o && this.lowFor ? this.lowFor[o.name] : this.low) + this.params.clearance; }
  // highest top among the objects resting on the table, except those in `skip`
  topOf(skip) { let top = 0; for (const n of this.objects) if (!skip.includes(n)) top = Math.max(top, this.objPos(n)[2] + n.half); return top; }
  // mocap height at which the open hand passes over every object not in `skip`
  travelZ(skip) { return this.topOf(skip) + this.params.travelClear - this.low; }

  // smallest gap (m) between the open hand's footprint and the objects not in `skip`,
  // with the mocap at `pos` and the hand at heading `yaw`
  clearance(pos, yaw, skip) {
    const items = this.objects.filter((n) => !skip.includes(n)).map((n) => { const q = this.objPos(n); return { x: q[0], y: q[1], top: q[2] + n.half, r: n.r }; });
    return this.clearanceTo(pos, yaw, items);
  }
  clearanceTo(pos, yaw, items) {
    let best = Infinity;
    const c = Math.cos(yaw), s = Math.sin(yaw), F = this.foot;
    for (const n of items) {
      const top = n.top + 0.01;
      const dx = n.x - pos[0], dy = n.y - pos[1];
      const lx = c * dx + s * dy, ly = -s * dx + c * dy;      // in the default-heading hand frame
      for (let i = 0; i < F.length; i += 3) {
        if (pos[2] + F[i + 2] > top) continue;
        const gap = Math.hypot(F[i] - lx, F[i + 1] - ly) - n.r - 0.5 * CELL;
        if (gap < best) best = gap;
      }
    }
    return best;
  }
  // the heading that keeps the hand clearest of the other objects; `at(yaw)` gives the mocap position.
  // For a box (`square` = the box), headings square to its sides are tried too and preferred: the
  // grasp is most reliable when the hand meets a face head-on.
  chooseYaw(at, skip, square) {
    const P = this.params, steps = 16, cands = [];
    for (let k = 0; k <= steps; k++) cands.push([-P.yawRange + 2 * P.yawRange * k / steps, 0]);
    if (square) {
      const R = this.d.xmat.subarray(9 * square.body, 9 * square.body + 9), y0 = Math.atan2(R[3], R[0]) - P.yaw;
      for (let k = -4; k <= 4; k++) { const y = y0 + k * square.faces; if (Math.abs(y) <= P.yawRange) cands.push([y, 0.008]); }
    }
    let best = 0, bestScore = -Infinity;
    for (const [yaw, bonus] of cands) {
      const score = Math.min(this.clearance(at(yaw), yaw, skip), 0.04) - 0.004 * Math.abs(yaw) + bonus;
      if (score > bestScore) { bestScore = score; best = yaw; }
    }
    return best;
  }

  // free spot for an object nearest to x, y (other objects at least placeSep away)
  freeSpotNear(x, y, except, avoidHand = false) {
    const P = this.params, m = 0.03;
    const clearOfHand = (px, py) => !avoidHand || !except ||
      this.clearanceTo(this.pos, this.yaw, [{ x: px, y: py, top: 2 * except.half, r: except.r }]) > 0.03;
    const ok = (px, py) => px > TABLE.x0 + m && px < TABLE.x1 - m && py > TABLE.y0 + m && py < TABLE.y1 - m &&
      this.objects.every((o) => o === except || o === this.holding || Math.hypot(this.objPos(o)[0] - px, this.objPos(o)[1] - py) >= P.placeSep) &&
      clearOfHand(px, py);
    if (ok(x, y)) return [x, y];
    for (let rad = 0.01; rad < 0.4; rad += 0.01) {
      for (let k = 0; k < 24; k++) { const a = 2 * Math.PI * k / 24, px = x + rad * Math.cos(a), py = y + rad * Math.sin(a); if (ok(px, py)) return [px, py]; }
    }
    return [Math.min(TABLE.x1 - m, Math.max(TABLE.x0 + m, x)), Math.min(TABLE.y1 - m, Math.max(TABLE.y0 + m, y))];
  }
  randomFreeSpot(except, rand = Math.random) {
    const m = 0.03;
    const x = TABLE.x0 + m + rand() * (TABLE.x1 - TABLE.x0 - 2 * m), y = TABLE.y0 + m + rand() * (TABLE.y1 - TABLE.y0 - 2 * m);
    return this.freeSpotNear(x, y, except);
  }

  writeMocap() {
    this.d.mocap_pos.set(this.pos, 3 * this.mocap);
    this.d.mocap_quat.set(this.quat, 4 * this.mocap);
  }

  // actuator targets from the per-digit closing progress and the squeeze level
  writeCtrl() {
    const ctrl = this.d.ctrl, o = this.poses.open, g = this.poses.grasp, sq = this.squeeze * this.sq;
    ctrl[this.act.WRJ2] = g.WRJ2; ctrl[this.act.WRJ1] = g.WRJ1;
    for (const grp in GROUPS) {
      const st = this.gs[grp];
      for (const a of GROUPS[grp]) {
        let v = st.target && st.target[a] !== undefined ? st.target[a] : o[a] + (g[a] - o[a]) * st.k;
        if (sq > 0) {
          if (/[FMRL]FJ3$/.test(a)) v += sq;
          else if (a.endsWith('J0')) v += 1.6 * sq;
          else if (a === 'THJ2') v += 0.8 * sq;
          else if (a === 'THJ1') v += sq;
        }
        ctrl[this.act[a]] = v;
      }
    }
  }

  // per-step hand update: advance free digits, freeze digits that touch something, then squeeze
  updateHand(h) {
    const P = this.params, d = this.d;
    if (this.closing) {
      this.tClose += h;
      let settled = true;
      for (const grp in GROUPS) {
        const st = this.gs[grp];
        if (this.tClose < (grp === 'TH' ? P.thumbDelay : P.fingerDelay)) { settled = false; continue; }
        if (!st.blocked && st.k < 1) {
          for (const a of SENSE[grp]) {
            const i = this.act[a], dir = Math.sign(this.poses.grasp[a] - this.poses.open[a]) || 1;
            const lag = dir * (d.ctrl[i] - d.actuator_length[i]);
            if (lag > P.blockErr * (a.endsWith('J0') ? 1.5 : 1)) { st.blocked = true; break; }
          }
          if (st.blocked) {                  // hold the pose where contact happened
            st.target = {};
            for (const a of GROUPS[grp]) st.target[a] = this.poses.open[a] + (this.poses.grasp[a] - this.poses.open[a]) * st.k;
          } else st.k = Math.min(1, st.k + h / P.closeTime);
        }
        if (!st.blocked && st.k < 1) settled = false;
      }
      const late = this.tClose > Math.max(P.thumbDelay, P.fingerDelay) + 1.6 * P.closeTime;
      if (settled || late) this.sq = Math.min(1, this.sq + h / P.squeezeTime);
    } else {
      for (const grp in GROUPS) {
        const st = this.gs[grp];
        if (st.target) {                     // resume opening from where the digit actually is
          st.k = Math.min(st.k, 1); st.target = null;
        }
        st.blocked = false;
        st.k = Math.max(0, st.k - h / P.openTime);
      }
      this.sq = Math.max(0, this.sq - 2 * h / P.openTime);
    }
    let s = 0; for (const grp in GROUPS) s += this.gs[grp].k;
    this.close = s / 5 + this.sq;
  }

  objPos(o) { const a = 3 * o.body; return [this.d.xpos[a], this.d.xpos[a + 1], this.d.xpos[a + 2]]; }
  graspPoint(o) { const w = this.graspOffset(o); return [this.pos[0] + w[0], this.pos[1] + w[1], this.pos[2] + w[2]]; }

  // ---------- commands ----------
  graspObject(name) {
    const o = this.objects.find((x) => x.name === name);
    if (!o || this.holding || this.task) return false;
    const op = this.objParams(o);
    this.poses.open = this.openPose(o);          // pre-shape the hand for this object while reaching
    this.poses.grasp = this.graspPose(o);
    this.squeeze = op.squeeze;
    this.closing = false;
    this.task = { kind: 'grasp', obj: o, phase: 'approach', t: 0 };
    return true;
  }
  placeAt(x, y) {
    if (!this.holding || this.task) return false;
    this.task = { kind: 'place', obj: this.holding, x, y, phase: 'carry', t: 0 };
    return true;
  }
  // give up a reach that has not touched anything yet (so the hand can go for something else)
  cancelReach() {
    if (!this.task || this.task.kind !== 'grasp' || this.task.phase !== 'approach') return false;
    this.task = null; this.turning = false;
    return true;
  }
  // send an object that is being carried somewhere else instead
  retarget(x, y) {
    const T = this.task;
    if (!T || T.kind !== 'place' || T.phase !== 'carry') return false;
    T.x = x; T.y = y; T.target = null;
    return true;
  }
  // move the grasp point (for an object of default size) to x, y, z, staying clear of the other objects
  moveTo(x, y, z) {
    if (this.task) return;
    const w = this.graspOffset(this.holding), held = this.holding;
    let zMin = this.minMocapZ();
    if (held) zMin = Math.max(zMin + 2 * held.half + 0.02, this.pos[2] + this.topOf([held]) + this.params.travelClear - (this.objPos(held)[2] - held.half));
    else zMin = Math.max(zMin, this.travelZ([]));
    this.goal = [x - w[0], y - w[1], Math.max(z - w[2], zMin)];
  }
  // put an object back on the table: at home if that spot is free, otherwise at the nearest free spot
  resetObject(o) {
    const d = this.d;
    if (this.holding === o) { this.holding = null; this.closing = false; }
    const [x, y] = this.freeSpotNear(o.home[0], o.home[1], o, true);
    d.qpos.set(o.home, o.qadr);
    d.qpos[o.qadr] = x; d.qpos[o.qadr + 1] = y;
    for (let i = 0; i < 6; i++) d.qvel[o.vadr + i] = 0;
  }

  // put back objects that were pushed off the table, or (block, can) knocked over, after a moment
  tidy(dt) {
    for (const o of this.objects) {
      if (o === this.holding || (this.task && this.task.obj === o)) { o.outFor = 0; continue; }
      const p = this.objPos(o), up = this.d.xmat[9 * o.body + 8];
      const off = !(p[0] > TABLE.x0 && p[0] < TABLE.x1 && p[1] > TABLE.y0 && p[1] < TABLE.y1);
      if (off || (o.upright && up < 0.87)) { o.outFor += dt; if (o.outFor > 2) { this.resetObject(o); o.outFor = 0; } } else o.outFor = 0;
    }
  }

  // ---------- task logic ----------
  near(target, tol) { return Math.hypot(this.pos[0] - target[0], this.pos[1] - target[1], this.pos[2] - target[2]) < tol; }
  // go to `target`, but first straight up if the hand is below its height (and only turn once up there)
  travel(target) {
    const rising = this.pos[2] < target[2] - 0.01 && Math.hypot(this.pos[0] - target[0], this.pos[1] - target[1]) > 0.01;
    this.goal = rising ? [this.pos[0], this.pos[1], target[2]] : target;
    this.turning = !rising;
    return !rising && this.near(target, 0.004) && Math.abs(this.yaw - this.yawGoal) < 0.02;
  }
  updateTask(dt) {
    const T = this.task;
    if (!T) return;
    T.t += dt;
    const P = this.params, o = T.obj;
    const go = (phase) => { T.phase = phase; T.t = 0; T.target = null; this.turning = false; };
    const p = this.objPos(o);
    if (T.kind === 'grasp') {
      const graspGoal = (yaw) => { const w = this.graspOffset(o, yaw); return [p[0] - w[0], p[1] - w[1], Math.max(p[2] - w[2], this.minMocapZ(o))]; };
      if (T.phase === 'approach') {
        if (!T.target) {
          this.yawGoal = this.chooseYaw(graspGoal, [o], o.faces && this.d.xmat[9 * o.body + 8] > 0.9 ? o : null);
          const g = graspGoal(this.yawGoal);
          T.target = [g[0], g[1], Math.max(g[2] + P.approach, this.travelZ([o]))];
        }
        if (this.travel(T.target) || T.t > 6) go('descend');
      } else if (T.phase === 'descend') {
        T.target = T.target || graspGoal(this.yaw);
        this.goal = T.target;
        if (this.near(T.target, 0.002) || T.t > 3) { go('close'); this.closing = true; this.tClose = 0; }
      } else if (T.phase === 'close') {
        if (this.sq >= 1 && T.t > 0.3) go('lift');
        else if (T.t > 2.5 * P.closeTime + 1) go('lift');
      } else if (T.phase === 'lift') {
        T.target = T.target || [this.pos[0], this.pos[1], this.pos[2] + P.lift];
        this.goal = T.target;
        if (this.near(T.target, 0.004) || T.t > 3) {
          const gp = this.graspPoint(o);
          const ok = p[2] > o.half + 0.05 && Math.hypot(p[0] - gp[0], p[1] - gp[1]) < 0.06;
          this.holding = ok ? o : null;
          if (!ok) this.closing = false;
          this.lastResult = { kind: 'grasp', obj: o.name, ok };
          this.task = null;
        }
      }
    } else if (T.kind === 'place') {
      if (T.phase === 'carry') {
        if (!T.target) {
          // where the object sits relative to the mocap, at the default heading
          const rel0 = rotZ([p[0] - this.pos[0], p[1] - this.pos[1], p[2] - this.pos[2]], -this.yaw);
          const zDown = this.pos[2] - (p[2] - o.half - 0.003);
          const at = (yaw) => { const r = rotZ(rel0, yaw); return [T.x - r[0], T.y - r[1], zDown]; };
          this.yawGoal = this.chooseYaw(at, [o]);
          const a = at(this.yawGoal);
          // high enough that the object passes over the others
          const up = Math.max(0, this.topOf([o]) + P.travelClear + 0.01 - (p[2] - o.half));
          T.target = [a[0], a[1], this.pos[2] + up];
        }
        if (this.travel(T.target) || T.t > 6) go('lower');
      } else if (T.phase === 'lower') {
        // down until the object's lowest point reaches the table, then hold still and let go
        T.target = T.target || [this.pos[0], this.pos[1], this.pos[2] - (p[2] - o.half)];
        if (!T.touched && this.geomLowest(o.geom) < 0.0015) { T.touched = true; T.target = this.pos.slice(); this.vel = [0, 0, 0]; T.t = 0; }
        this.goal = T.target;
        if ((T.touched ? T.t > 0.15 : this.near(T.target, 0.002)) || T.t > 3) go('open');
      } else if (T.phase === 'open') {
        this.closing = false;
        if (T.t > P.openTime + 0.2) go('retreat');
      } else if (T.phase === 'retreat') {
        T.target = T.target || [this.pos[0], this.pos[1], this.pos[2] + 0.08];
        this.goal = T.target;
        if (this.near(T.target, 0.005) || T.t > 2) {
          this.holding = null;
          this.lastResult = { kind: 'place', obj: o.name, ok: true };
          this.task = null;
        }
      }
    }
  }

  // ---------- simulation ----------
  step(dt) {
    const { mj, m, d } = this, h = m.opt.timestep, P = this.params;
    let n = Math.max(1, Math.round(dt / h));
    while (n-- > 0) {
      this.updateTask(h);
      const k = P.gain, c = 2 * Math.sqrt(k);      // critically damped, speed-limited
      for (let i = 0; i < 3; i++) this.vel[i] += (k * (this.goal[i] - this.pos[i]) - c * this.vel[i]) * h;
      const sp = Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
      if (sp > P.speed) for (let i = 0; i < 3; i++) this.vel[i] *= P.speed / sp;
      for (let i = 0; i < 3; i++) this.pos[i] += this.vel[i] * h;
      if (this.turning && this.yaw !== this.yawGoal) {
        const dy = this.yawGoal - this.yaw, lim = P.yawRate * h;
        this.yaw += Math.max(-lim, Math.min(lim, dy));
        this.quat = this.quatAt(this.yaw);
      }
      this.updateHand(h);
      this.writeMocap();
      this.writeCtrl();
      mj.mj_step(m, d);
      for (const o of this.objects) if (this.objPos(o)[2] < -0.25 && o !== this.holding) this.resetObject(o);
    }
  }
}

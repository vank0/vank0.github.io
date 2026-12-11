// An exercise on one body, shared with FORTIVS Gladiator (copied there verbatim):
// the gear it is done with and on, set up once for that body, then the body and
// its gear posed at any moment of the exercise.
import * as THREE from 'three';
import { moveAt } from './moves.js';
import { perform, settle, tweenPose, getPose, grip, jointWorld, JI, BI } from './rig.js';

const METAL = new THREE.MeshStandardMaterial({ color: '#9ba1a9', metalness: 0.8, roughness: 0.32 });
const RUBBER = new THREE.MeshStandardMaterial({ color: '#25272c', roughness: 0.85 });
const PAD = new THREE.MeshStandardMaterial({ color: '#34373e', roughness: 0.7 });
const MAT = new THREE.MeshStandardMaterial({ color: '#2d3c42', roughness: 0.95 }); // an exercise mat's rubber
const FRAME = new THREE.MeshStandardMaterial({ color: '#5d636c', metalness: 0.5, roughness: 0.5 });
const BAND = new THREE.MeshStandardMaterial({ color: '#4f8f5a', roughness: 0.6 });
const CABLE = new THREE.MeshStandardMaterial({ color: '#2b2d31', roughness: 0.5 });
const BALL = new THREE.MeshStandardMaterial({ color: '#7a5a43', roughness: 0.75 });
const SWISS = new THREE.MeshStandardMaterial({ color: '#6f8fb3', roughness: 0.55 });
const WALL = new THREE.MeshStandardMaterial({ color: '#c9c8c2', roughness: 0.9 });
const UP = new THREE.Vector3(0, 1, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const ROD = new THREE.CylinderGeometry(1, 1, 1, 20); // radius 1, height 1, along y
const BALLG = new THREE.SphereGeometry(1, 24, 16);
const part = (geo, mat, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const cyl = (r, h, mat, y = 0) => {
  const m = part(ROD, mat, r, h, r);
  m.position.y = y;
  return m;
};
/** A rod from a to b (body space) of radius r. */
function span(o, a, b, r) {
  const d = b.clone().sub(a);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.scale.set(r, Math.max(d.length(), 1e-4), r);
  o.quaternion.setFromUnitVectors(UP, d.normalize());
}

/** The gear and set-up for exercises on bodies of D's topology (decode() of bodies.txt). */
export function player(D) {
  // Vertices by the bone that moves them most: the parts props are placed under.
  const DOM = new Uint8Array(D.n);
  for (let v = 0; v < D.n; v++) {
    let k = v * 4;
    for (let j = k + 1; j < v * 4 + 4; j++) if (D.skin.weight[j] > D.skin.weight[k]) k = j;
    DOM[v] = D.skin.index[k];
  }
  const PARTS = { hips: ['hips'], chest: ['chest', 'spine'], spine: ['spine', 'chest'], torso: ['hips', 'spine', 'chest'], feet: ['foot.L', 'foot.R'], 'foot.L': ['foot.L'], 'foot.R': ['foot.R'], hands: ['hand.L', 'hand.R'], 'hand.R': ['hand.R'], upperarm: ['upperarm.L', 'upperarm.R'], shin: ['shin.L', 'shin.R'], thigh: ['thigh.L', 'thigh.R'], 'hand.L': ['hand.L'], forearms: ['forearm.L', 'forearm.R'], 'forearm.L': ['forearm.L'], 'forearm.R': ['forearm.R'] };
  const partVerts = {};
  const vertsOf = (name) => (partVerts[name] ??= (() => {
    const want = new Set(PARTS[name].map((n) => BI[n]));
    const out = [];
    for (let v = 0; v < D.n; v++) if (want.has(DOM[v])) out.push(v);
    return out;
  })());
  /** Bounds of a part on the posed body (body space). */
  function bounds(b, name) {
    const P = b.rig.posed;
    const o = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const v of vertsOf(name)) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      if (x < o.x0) o.x0 = x; if (x > o.x1) o.x1 = x;
      if (y < o.y0) o.y0 = y; if (y > o.y1) o.y1 = y;
      if (z < o.z0) o.z0 = z; if (z > o.z1) o.z1 = z;
    }
    return o;
  }
  const at = (b, j) => b.mesh.worldToLocal(jointWorld(b.rig, JI[j], new THREE.Vector3()));
  const mid = (rig, out) => grip(rig, 'L', out).add(grip(rig, 'R', new THREE.Vector3())).multiplyScalar(0.5);
  const from = (b, side) => (side === 'mid' ? mid(b.rig, new THREE.Vector3()) : side.startsWith('foot') ? at(b, `ankle.${side.slice(-1)}`) : grip(b.rig, side, new THREE.Vector3()));

  // What an exercise is done with and on. make() builds it; static ones are placed once from key q.at (setUp), the rest every frame.
  const PROPS = {
    bar: {
      make: (q) => {
        const L = q.len ?? 2.2;
        if (q.stick) return Object.assign(new THREE.Group().add(cyl(0.012, L, PAD)), { userData: { plates: [] } }); // a broomstick, held wide
        const sl = Math.min(0.44, L * 0.2);
        const plates = q.plates ? [cyl(0.225, 0.11, RUBBER, L / 2 - sl + 0.07), cyl(0.225, 0.11, RUBBER, -(L / 2 - sl + 0.07))] : [];
        const g = new THREE.Group().add(cyl(0.014, L - 2 * sl, METAL), cyl(0.025, sl, METAL, L / 2 - sl / 2), cyl(0.025, sl, METAL, -(L / 2 - sl / 2)), ...plates);
        g.userData.plates = plates;
        return g;
      },
      place: (o, b, m, set) => {
        const L = grip(b.rig, 'L', new THREE.Vector3());
        const R = grip(b.rig, 'R', new THREE.Vector3());
        o.position.copy(L).add(R).multiplyScalar(0.5);
        o.quaternion.setFromUnitVectors(UP, L.sub(R).normalize());
        const r = m.rests ? Math.max(0.1, set.low) : 0.225; // a bar put down on the floor between reps: plates as tall as it lies low
        for (const p of o.userData.plates) p.scale.set(r, 0.11, r);
      },
    },
    bell: {
      make: () => new THREE.Group().add(cyl(0.016, 0.2, METAL), cyl(0.055, 0.06, RUBBER, 0.12), cyl(0.055, 0.06, RUBBER, -0.12)),
      place: (o, b, m, set, q) => {
        o.position.copy(from(b, q.side));
        if (q.side === 'mid') { o.quaternion.identity(); return; } // one weight held upright in both hands
        const a = (j) => at(b, `${j}.${q.side}`);
        o.quaternion.setFromUnitVectors(UP, a('index0').sub(a('pinky0')).normalize()); // across the palm
      },
    },
    kb: {
      make: () => {
        const g = new THREE.Group().add(part(BALLG, RUBBER, 0.085, 0.085, 0.085), cyl(0.01, 0.1, METAL, 0.06));
        g.children[0].position.y = -0.11;
        return g;
      },
      place: (o, b, m, set, q) => o.position.copy(from(b, q.side)),
    },
    ball: {
      make: (q) => part(BALLG, q.swiss ? SWISS : BALL, q.r ?? 0.11, q.r ?? 0.11, q.r ?? 0.11), // swiss: an exercise ball held in the hands
      place: (o, b) => o.position.copy(mid(b.rig, new THREE.Vector3())),
    },
    line: {
      make: (q) => part(ROD, q.band ? BAND : CABLE),
      place: (o, b, m, set, q) => span(o, from(b, q.from ?? 'mid'), new THREE.Vector3(...q.to).multiplyScalar(b.rig.scale).add(set.base), q.band ? 0.01 : 0.008), // thicker than life, to be seen
    },
    strap: { // a band from the hands (or one hand) round the ball of a foot
      make: () => new THREE.Group().add(part(ROD, BAND), part(ROD, BAND)),
      place: (o, b, m, set, q) => {
        const ankle = at(b, `ankle.${q.foot}`);
        const sole = at(b, `toes.${q.foot}`).lerp(ankle, 0.3).addScaledVector(ankle.clone().sub(at(b, `knee.${q.foot}`)).normalize(), 0.03); // under the ball of the foot
        const hands = q.hands === 'both' ? ['L', 'R'] : [q.hands];
        o.children.forEach((c, k) => {
          c.visible = k < hands.length;
          if (c.visible) span(c, grip(b.rig, hands[k], new THREE.Vector3()), sole, 0.008);
        });
      },
    },
    landmine: {
      make: () => part(ROD, METAL),
      place: (o, b, m, set) => span(o, new THREE.Vector3(0, 0.03, 1.75 * b.rig.scale).add(set.base), mid(b.rig, new THREE.Vector3()), 0.025),
    },
    platform: {
      make: () => part(BOX, PAD, 0.6, 0.04, 0.5),
      place: (o, b) => {
        const n = new THREE.Vector3(0, 0.66, 0.74).normalize(); // the sled's travel
        o.position.copy(at(b, 'ankle.L')).add(at(b, 'ankle.R')).multiplyScalar(0.5).addScaledVector(n, 0.08 * b.rig.scale);
        o.quaternion.setFromUnitVectors(UP, n);
      },
    },
    swiss: {
      make: () => part(BALLG, SWISS),
      place: (o, b, m, set, q) => {
        const p = bounds(b, q.under);
        const r = Math.max(0.2, p.y0 / 2);
        o.scale.setScalar(r);
        o.position.set((p.x0 + p.x1) / 2, r, (p.z0 + p.z1) / 2);
      },
    },
    // Static: placed under or beside the body as it is at key q.at.
    wall: { // a wall what rests on it (q.on: a part) touches, facing the way q.face points
      make: () => part(BOX, WALL),
      fit: (o, b, m, set, q) => {
        const n = new THREE.Vector3(...q.face).normalize();
        const P = b.rig.posed;
        let far = -Infinity;
        let cx = 0;
        let cz = 0;
        const vs = vertsOf(q.on);
        for (const v of vs) {
          far = Math.max(far, P[v * 3] * n.x + P[v * 3 + 2] * n.z);
          cx += P[v * 3];
          cz += P[v * 3 + 2];
        }
        o.scale.set(1.6, 2.4, 0.08);
        o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        o.position.set(cx / vs.length, 1.2, cz / vs.length);
        o.position.addScaledVector(n, far + 0.04 - o.position.x * n.x - o.position.z * n.z);
      },
    },
    frame: { // a door frame: the jambs just past the forearms, a lintel over the head
      make: () => new THREE.Group().add(part(BOX, FRAME), part(BOX, FRAME), part(BOX, FRAME)),
      fit: (o, b) => {
        const [l, r, top] = o.children;
        const L = bounds(b, 'forearm.L');
        const R = bounds(b, 'forearm.R');
        const z = Math.max(L.z1, R.z1) + 0.06;
        l.scale.set(0.1, 2.1, 0.12);
        l.position.set((L.x0 + L.x1) / 2, 1.05, z);
        r.scale.set(0.1, 2.1, 0.12);
        r.position.set((R.x0 + R.x1) / 2, 1.05, z);
        top.scale.set(l.position.x - r.position.x + 0.1, 0.1, 0.12);
        top.position.set((l.position.x + r.position.x) / 2, 2.1, z);
      },
    },
    box: {
      make: () => part(BOX, PAD),
      fit: (o, b, m, set, q) => {
        const p = bounds(b, q.under);
        const h = Math.max(0.02, p.y0);
        const [w, d] = q.size ?? [0.4, 0.4];
        const depth = Math.max(d, q.under === 'hips' ? 0 : p.z1 - p.z0 + 0.06);
        o.scale.set(Math.max(w, p.x1 - p.x0 + 0.06), h, depth);
        o.position.set((p.x0 + p.x1) / 2, h / 2, q.behind ? p.z1 - depth / 2 : (p.z0 + p.z1) / 2); // behind: the box runs back from the fingertips, a bench dip's hips drop past its front edge
      },
    },
    bench: {
      make: () => part(BOX, PAD),
      fit: (o, b) => {
        const p = bounds(b, 'torso');
        o.scale.set(0.3, Math.max(0.02, p.y0), 1.2);
        o.position.set(b.rig.bones[0].position.x, p.y0 / 2, (p.z0 + p.z1) / 2 - 0.1);
      },
    },
    pad: {
      make: (q) => new THREE.Group().add(part(BOX, q.wall ? WALL : PAD), cyl(0.03, 1, FRAME)),
      fit: (o, b, m, set, q) => {
        const arm = q.under === 'upperarm'; // a preacher pad under both upper arms, else a backrest along the trunk
        const two = (j) => at(b, `${j}.L`).add(at(b, `${j}.R`)).multiplyScalar(0.5);
        const H = arm ? two('shoulder') : at(b, 'hips');
        const N = arm ? two('elbow') : at(b, 'neck');
        const u = N.clone().sub(H);
        const len = u.length() + 0.12;
        u.normalize();
        const n = new THREE.Vector3(0, u.z, -u.y).normalize().multiplyScalar(q.side === 'front' || arm ? -1 : 1); // toward the back (or chest); the back of the arms
        let off = 0;
        const P = b.rig.posed;
        for (const v of vertsOf(arm ? 'upperarm' : 'torso')) off = Math.max(off, (P[v * 3] - H.x) * n.x + (P[v * 3 + 1] - H.y) * n.y + (P[v * 3 + 2] - H.z) * n.z);
        const [slab, post] = o.children;
        if (q.wall) {
          slab.scale.set(1.4, 2.2, 0.06);
          slab.position.set(H.x, 1.1, H.z + n.z * (off + 0.03));
          post.visible = false;
          return;
        }
        const p = arm && bounds(b, 'upperarm');
        slab.scale.set(arm ? p.x1 - p.x0 + 0.04 : 0.34, len, 0.07);
        slab.position.copy(H).addScaledVector(u, len * 0.42).addScaledVector(n, off + 0.035);
        slab.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        slab.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0).applyQuaternion(slab.quaternion), u));
        const foot = slab.position.clone().addScaledVector(u, arm ? len * 0.45 : 0); // under a preacher pad the post stands past the elbows, between the knees
        post.visible = foot.y > 0.1;
        span(post, new THREE.Vector3(foot.x, 0, foot.z), foot, 0.03);
      },
    },
    rack: {
      make: () => {
        const g = new THREE.Group().add(cyl(0.016, 1.3, METAL), cyl(0.025, 1, FRAME), cyl(0.025, 1, FRAME)); // a pull-up bar on two posts
        g.children[0].rotation.z = Math.PI / 2;
        return g;
      },
      fit: (o, b, m, set) => {
        const [top, ...posts] = o.children;
        o.position.set(set.bar.x, 0, set.bar.z);
        top.position.y = set.bar.y;
        posts.forEach((p, k) => { p.scale.y = set.bar.y; p.position.set(k ? -0.65 : 0.65, set.bar.y / 2, 0); });
      },
    },
    bars: {
      make: () => new THREE.Group().add(...[0, 1].flatMap(() => [cyl(0.02, 0.7, METAL), cyl(0.025, 1, FRAME)])),
      fit: (o, b, m, set) => {
        const y = set.bar.y;
        const hands = [grip(b.rig, 'L', new THREE.Vector3()), grip(b.rig, 'R', new THREE.Vector3())];
        hands.forEach((h, k) => {
          const [rail, post] = o.children.slice(k * 2, k * 2 + 2);
          rail.rotation.x = Math.PI / 2;
          rail.position.set(h.x, y, h.z);
          post.scale.y = y;
          post.position.set(h.x, y / 2, h.z - 0.3);
        });
      },
    },
    stack: {
      make: () => part(BOX, FRAME),
      fit: (o, b, m, set, q) => {
        const a = new THREE.Vector3(...q.to).multiplyScalar(b.rig.scale).add(set.base);
        const h = Math.max(a.y + 0.15, 1.9);
        const out = new THREE.Vector3(a.x, 0, a.z).sub(new THREE.Vector3(set.base.x, 0, set.base.z)).normalize().multiplyScalar(0.12);
        o.scale.set(0.3, h, 0.18);
        o.position.set(a.x + out.x, h / 2, a.z + out.z);
      },
    },
    roller: {
      make: (q) => {
        const r = cyl(0.075, 0.9, SWISS);
        r.rotation[q.along === 'z' ? 'x' : 'z'] = Math.PI / 2; // across the body
        return new THREE.Group().add(r);
      },
      fit: (o, b, m, set, q) => {
        const p = bounds(b, q.under ?? 'torso');
        o.position.set((p.x0 + p.x1) / 2, 0.075, (p.z0 + p.z1) / 2);
      },
    },
    sled: {
      make: () => part(BOX, FRAME),
      fit: (o, b) => {
        const h = mid(b.rig, new THREE.Vector3());
        o.scale.set(0.6, Math.max(0.3, h.y), 0.5);
        o.position.set(h.x, Math.max(0.3, h.y) / 2, h.z + 0.3);
      },
    },
  };
  const fixOf = (b, m, set, air = 0) => ({ lo: m.fix ? set.lo : undefined, up: ((m.up ?? 0) + air) * b.rig.scale });
  /** What an exercise needs from a body, once: steady framing, how low the bar comes, the floor it is held at, where the gear stands. */
  function setUp(b, m) {
    const set = { reach: 0, height: 0, low: Infinity, lo: Infinity, bar: null, base: new THREE.Vector3(b.rig.rest[0].x, 0, b.rig.rest[0].z) }; // base: under the pelvis at rest, where gear anchors are measured from
    const pose = (i, fix, hang) => {
      perform(b.rig, moveAt({ ...m, cycle: [[i, 1]] }, 0));
      return settle(b.rig, b.rest, D.skin.index, D.skin.weight, hang, 1, fix);
    };
    m.keys.forEach((_, i) => (set.lo = Math.min(set.lo, pose(i).lo)));
    let hang = -Infinity;
    const feet = new Set([BI['foot.L'], BI['foot.R']]);
    let touch = 0;
    const near = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    m.keys.forEach((key, i) => {
      const e = pose(i, fixOf(b, m, set, key.air));
      const P = b.rig.posed;
      for (let v = 0; v < D.n; v += 3) { // what lies by the floor: more than the feet on it wants a mat
        const y = P[v * 3 + 1];
        if (y > 0.25) continue;
        if (y < 0.02 && !feet.has(DOM[v])) touch++;
        near.x0 = Math.min(near.x0, P[v * 3]); near.x1 = Math.max(near.x1, P[v * 3]);
        near.z0 = Math.min(near.z0, P[v * 3 + 2]); near.z1 = Math.max(near.z1, P[v * 3 + 2]);
      }
      set.reach = Math.max(set.reach, e.reach);
      set.height = Math.max(set.height, e.height);
      const g = mid(b.rig, new THREE.Vector3());
      set.low = Math.min(set.low, g.y);
      if (m.ground === 'hang' && g.y > hang) { hang = g.y; set.bar = g; } // the highest the hands come over the lowest point: the feet clear the floor in every key
    });
    if (set.bar) set.bar.y += 0.12 * b.rig.scale;
    if (touch > 20 && m.ground !== 'hang') set.mat = near; // hands, knees, a back or a seat on the floor
    // Static gear, from the key it is set up for.
    set.fit = m.props.map((q, j) => (PROPS[q.kind]?.fit ? j : -1)).filter((j) => j >= 0);
    for (const j of set.fit) {
      const q = m.props[j];
      const i = Math.min(q.at ?? 0, m.keys.length - 1);
      pose(i, fixOf(b, m, set, m.keys[i].air), set.bar?.y);
      PROPS[q.kind].fit(b.props[j], b, m, set, q);
    }
    if (m.props.some((q) => q.kind === 'bar' || q.kind === 'bench' || q.kind === 'landmine')) set.reach = Math.max(set.reach, 1.1);
    for (const q of m.props) if (q.kind === 'stack') set.reach = Math.max(set.reach, Math.max(Math.abs(q.to[0]), Math.abs(q.to[2])) * b.rig.scale + 0.3); // the weight stacks beside or before the body, in either view
    if (set.bar) {
      set.reach = Math.max(set.reach, 0.7);
      set.height = Math.max(set.height, set.bar.y + 0.1);
    }
    return set;
  }

  const drop = (b) => {
    for (const o of b.props ?? []) b.pivot.remove(o);
    b.props = [];
  };
  return {
    /**
     * Exercise m (a drill) on body b ({ rig, rest, mesh, pivot }): its gear made
     * and set up for this body. frame(t) poses body and gear t s in; with f < 1
     * the pose blends in from pose `was` (getPose at height h). stop() takes the gear away.
     */
    start(b, m) {
      drop(b);
      b.props = m.props.map((q) => PROPS[q.kind]?.make(q) ?? new THREE.Group());
      for (const o of b.props) b.pivot.add(o);
      const set = setUp(b, m);
      if (set.mat) { // an exercise mat under everything that lies by the floor, at least a standard one (61 x 183 cm)
        const { x0, x1, z0, z1 } = set.mat;
        const long = z1 - z0 >= x1 - x0;
        const w = Math.max(long ? 0.61 : 1.83, x1 - x0 + 0.2);
        const d = Math.max(long ? 1.83 : 0.61, z1 - z0 + 0.2);
        const o = part(BOX, MAT, w, 0.006, d);
        o.position.set((x0 + x1) / 2, 0.003, (z0 + z1) / 2);
        b.pivot.add(o);
        b.props.push(o);
      }
      return {
        set,
        frame(t, f = 1, was, h) {
          const p = moveAt(m, t);
          perform(b.rig, p);
          if (f < 1 && was) tweenPose(b.rig, was, getPose(b.rig, h), f, h);
          settle(b.rig, b.rest, D.skin.index, D.skin.weight, set.bar?.y, f, fixOf(b, m, set, p.air));
          m.props.forEach((q, j) => PROPS[q.kind]?.place?.(b.props[j], b, m, set, q));
        },
        stop: () => drop(b),
      };
    },
  };
}

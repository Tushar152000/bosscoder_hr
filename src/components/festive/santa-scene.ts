/**
 * three.js scene for the Christmas fly-by: a low-poly Santa in his sleigh, pulled
 * by two galloping reindeer (the lead one's nose glows), trailing gold sparkles,
 * crosses a transparent canvas from left to right.
 *
 * Built from primitives — no model or texture files. Loaded only via dynamic
 * import (see santa-flyby.tsx), so three.js never weighs down normal page loads.
 * It renders only while Santa is on screen and skips flights while the tab is
 * hidden.
 */
import * as THREE from 'three';

const FLIGHT_MS = 9000;
const EVERY_MS = 32000;
const FIRST_AFTER_MS = 1500;

export interface SantaSceneOptions {
  /** Dev preview: draw one frame at this point of the flight (0–1) and stop. */
  freezeAt?: number;
}

export function startSantaScene(canvas: HTMLCanvasElement, opts: SantaSceneOptions = {}): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0.4, 16);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c6e0, 1.25));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(4, 8, 10);
  scene.add(sun);

  const disposables: { dispose(): void }[] = [];
  const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, flatShading: true, ...extra });
    disposables.push(m);
    return m;
  };
  const M = {
    red: mat(0xd42338, { roughness: 0.4 }),
    darkRed: mat(0x9e1426),
    gold: mat(0xe8b23a, { metalness: 0.75, roughness: 0.3 }),
    white: mat(0xf8fafc, { roughness: 0.95 }),
    skin: mat(0xf5c9a5),
    black: mat(0x1f2937),
    sack: mat(0x9c6b3c),
    green: mat(0x2e9e5b),
    deer: mat(0x8b5a2b),
    deerDark: mat(0x5c3a1e),
    deerLight: mat(0xc49a6c),
    nose: mat(0xff1744, { emissive: 0xff1744, emissiveIntensity: 1.6, flatShading: false }),
    darkNose: mat(0x2b1a10),
  };
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    disposables.push(geo);
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    return o;
  };

  // ── The whole team ─────────────────────────────────────────────────────────
  const team = new THREE.Group();
  const rig = new THREE.Group(); // bobs and tilts inside `team`
  team.add(rig);
  scene.add(team);

  // Sleigh body: a side profile, extruded
  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  profile.lineTo(3.2, 0);
  profile.quadraticCurveTo(3.85, 0.05, 3.6, 0.75);
  profile.lineTo(3.35, 1.15);
  profile.lineTo(0.5, 1.15);
  profile.lineTo(0.15, 2.1);
  profile.quadraticCurveTo(-0.15, 2.35, -0.4, 2.05);
  profile.lineTo(-0.45, 0.55);
  profile.quadraticCurveTo(-0.4, 0, 0, 0);
  const bodyGeo = new THREE.ExtrudeGeometry(profile, { depth: 1.6, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 10 });
  const sleigh = mesh(bodyGeo, M.red, -5.2, -1.25, -0.8);
  rig.add(sleigh);
  rig.add(mesh(new THREE.BoxGeometry(3, 0.09, 1.75), M.gold, -3.45, -0.12, 0));
  // Runners
  for (const z of [-0.62, 0.62]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-5.9, -1.35, z), new THREE.Vector3(-5.6, -1.7, z), new THREE.Vector3(-1.4, -1.7, z),
      new THREE.Vector3(-0.7, -1.5, z), new THREE.Vector3(-0.6, -1.05, z),
    ]);
    rig.add(mesh(new THREE.TubeGeometry(curve, 40, 0.075, 6), M.gold));
    for (const x of [-4.7, -2.3]) {
      const strut = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 6), M.gold, x, -1.47, z);
      rig.add(strut);
    }
  }

  // Gift sack and a present
  const sackObj = mesh(new THREE.IcosahedronGeometry(0.78, 1), M.sack, -4.5, 0.55, 0);
  sackObj.scale.set(1, 1.15, 1);
  rig.add(sackObj);
  const gift = new THREE.Group();
  gift.add(mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), M.green));
  gift.add(mesh(new THREE.BoxGeometry(0.62, 0.62, 0.12), M.gold));
  gift.add(mesh(new THREE.BoxGeometry(0.12, 0.62, 0.62), M.gold));
  gift.position.set(-4.95, 1.2, 0.35);
  gift.rotation.set(0.2, 0.5, 0.25);
  rig.add(gift);

  // Santa
  const santa = new THREE.Group();
  santa.position.set(-3.2, 0, 0);
  santa.add(mesh(new THREE.CylinderGeometry(0.5, 0.75, 1.3, 10), M.red, 0, 0.55, 0));
  santa.add(mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.16, 10), M.black, 0, 0.32, 0));
  santa.add(mesh(new THREE.BoxGeometry(0.22, 0.18, 0.08), M.gold, 0.12, 0.32, 0.66));
  santa.add(mesh(new THREE.SphereGeometry(0.38, 14, 12), M.skin, 0.05, 1.5, 0));
  const beard = mesh(new THREE.SphereGeometry(0.36, 12, 10), M.white, 0.2, 1.3, 0);
  beard.scale.set(0.9, 1.15, 0.95);
  santa.add(beard);
  santa.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), M.black, 0.33, 1.6, 0.14));
  santa.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), mat(0xf09a8a), 0.42, 1.5, 0));
  const hat = mesh(new THREE.ConeGeometry(0.37, 0.95, 12), M.red, -0.12, 2.12, 0);
  hat.rotation.z = 0.55;
  santa.add(hat);
  const brim = mesh(new THREE.TorusGeometry(0.36, 0.11, 8, 18), M.white, 0.03, 1.8, 0);
  brim.rotation.x = Math.PI / 2;
  santa.add(brim);
  santa.add(mesh(new THREE.SphereGeometry(0.13, 10, 8), M.white, -0.5, 2.42, 0));
  const arm = mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.05, 8), M.red, 0.55, 0.95, 0.35);
  arm.rotation.z = -1.1;
  santa.add(arm);
  santa.add(mesh(new THREE.SphereGeometry(0.15, 8, 6), M.black, 1.05, 0.72, 0.35));
  rig.add(santa);

  // Reindeer
  type Deer = { legs: THREE.Group[]; phase: number };
  const deer: Deer[] = [];
  const makeDeer = (x: number, y: number, lead: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    const body = mesh(new THREE.CapsuleGeometry(0.42, 1.25, 4, 10), M.deer);
    body.rotation.z = Math.PI / 2;
    g.add(body);
    const belly = mesh(new THREE.CapsuleGeometry(0.3, 0.9, 4, 8), M.deerLight, 0.05, -0.17, 0);
    belly.rotation.z = Math.PI / 2;
    g.add(belly);
    const neck = mesh(new THREE.CylinderGeometry(0.17, 0.26, 0.85, 8), M.deer, 1.05, 0.5, 0);
    neck.rotation.z = -0.65;
    g.add(neck);
    const head = mesh(new THREE.SphereGeometry(0.3, 12, 10), M.deer, 1.42, 0.92, 0);
    head.scale.set(1.45, 0.85, 0.85);
    g.add(head);
    g.add(mesh(new THREE.SphereGeometry(lead ? 0.12 : 0.08, 10, 8), lead ? M.nose : M.darkNose, 1.86, 0.86, 0));
    g.add(mesh(new THREE.SphereGeometry(0.045, 6, 6), M.black, 1.55, 1.02, 0.2));
    for (const z of [-0.14, 0.14]) {
      const ear = mesh(new THREE.ConeGeometry(0.07, 0.22, 6), M.deerDark, 1.22, 1.13, z);
      ear.rotation.z = 0.9;
      g.add(ear);
      // Antler: main beam + two tines
      const beam = mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.7, 5), M.deerDark, 1.25, 1.42, z * 1.4);
      beam.rotation.z = 0.35;
      g.add(beam);
      for (const [dy, rz] of [[0.12, -0.7], [0.32, -0.5]] as const) {
        const tine = mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.28, 5), M.deerDark, 1.2 + dy * 0.25, 1.35 + dy, z * 1.4);
        tine.rotation.z = rz;
        g.add(tine);
      }
    }
    g.add(mesh(new THREE.SphereGeometry(0.13, 8, 6), M.white, -0.95, 0.25, 0));
    // Collar with a bell
    const collar = mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 14), M.red, 0.85, 0.3, 0);
    collar.rotation.set(Math.PI / 2, 0.65, 0);
    g.add(collar);
    g.add(mesh(new THREE.SphereGeometry(0.08, 8, 6), M.gold, 0.92, 0.12, 0.12));
    // Legs hang from hip pivots so they can swing
    const legs: THREE.Group[] = [];
    for (const [lx, lz] of [[0.6, 0.22], [0.6, -0.22], [-0.6, 0.22], [-0.6, -0.22]] as const) {
      const hip = new THREE.Group();
      hip.position.set(lx, -0.2, lz);
      hip.add(mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.95, 6), M.deer, 0, -0.47, 0));
      hip.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 6), M.deerDark, 0, -0.95, 0));
      g.add(hip);
      legs.push(hip);
    }
    if (lead) {
      const glow = new THREE.PointLight(0xff1744, 2.2, 2.5);
      glow.position.set(1.95, 0.86, 0.2);
      g.add(glow);
    }
    rig.add(g);
    deer.push({ legs, phase: deer.length * 1.3 });
  };
  makeDeer(0.6, -0.15, false);
  makeDeer(3.6, 0.05, true);

  // Reins: Santa's mitten → each reindeer's collar
  const hand = new THREE.Vector3(-2.15, 0.72, 0.35);
  for (const end of [new THREE.Vector3(1.45, 0.2, 0.15), new THREE.Vector3(4.45, 0.4, 0.15)]) {
    const mid = hand.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.35, 0));
    rig.add(mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(hand, mid, end), 24, 0.025, 4), M.gold));
  }

  team.rotation.y = -0.32; // a three-quarter view from the front
  team.scale.setScalar(0.85);

  // ── Sparkle trail ──────────────────────────────────────────────────────────
  const N = 160;
  const pos = new Float32Array(N * 3);
  const life = new Float32Array(N); // seconds left; 0 = free
  const vel = new Float32Array(N * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  disposables.push(sparkGeo);
  const sprite = makeSparkTexture();
  disposables.push(sprite);
  const sparkMat = new THREE.PointsMaterial({
    size: 0.55, map: sprite, color: 0xffcf4a, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  disposables.push(sparkMat);
  scene.add(new THREE.Points(sparkGeo, sparkMat));
  let nextSpark = 0;
  const tail = new THREE.Vector3();

  // ── Sizing ─────────────────────────────────────────────────────────────────
  let halfW = 10;
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
  };
  resize();
  window.addEventListener('resize', resize);

  // ── Flight ─────────────────────────────────────────────────────────────────
  let raf = 0;
  let flightStart = 0;
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const frame = (now: number, p: number) => {
    const t = now / 1000;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    const span = halfW + 5;
    team.position.x = -span + p * span * 2;
    team.position.y = Math.sin(p * Math.PI * 2) * 0.35 + 0.1;
    rig.position.y = Math.sin(t * 3.2) * 0.18;
    rig.rotation.z = Math.cos(t * 3.2) * 0.04 + 0.03;
    for (const d of deer) {
      d.legs.forEach((leg, i) => {
        leg.rotation.z = Math.sin(t * 11 + d.phase + (i < 2 ? 0 : Math.PI)) * 0.55;
      });
    }
    // Emit sparkles from the back of the sleigh
    team.updateMatrixWorld();
    tail.set(-5.8, -0.6, 0).applyMatrix4(rig.matrixWorld);
    nextSpark -= dt;
    while (nextSpark <= 0) {
      nextSpark += 0.012;
      const i = life.findIndex((l) => l <= 0);
      if (i < 0) break;
      life[i] = 0.9 + Math.random() * 0.7;
      pos.set([tail.x + (Math.random() - 0.5) * 0.3, tail.y + (Math.random() - 0.5) * 0.5, tail.z], i * 3);
      vel.set([-0.4 - Math.random() * 0.6, (Math.random() - 0.3) * 0.5, 0], i * 3);
    }
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) { pos[i * 3 + 1] = -999; continue; }
      life[i] -= dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt - 0.15 * dt;
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkMat.opacity = 0.95;
    renderer.render(scene, camera);
  };

  const tick = (now: number) => {
    if (!flightStart) flightStart = now;
    const p = (now - flightStart) / FLIGHT_MS;
    if (p >= 1) {
      renderer.clear();
      raf = 0;
      return;
    }
    frame(now, p);
    raf = requestAnimationFrame(tick);
  };

  const launch = () => {
    timer = setTimeout(launch, EVERY_MS);
    if (document.hidden || raf) return;
    flightStart = 0;
    last = 0;
    life.fill(0);
    raf = requestAnimationFrame(tick);
  };

  if (opts.freezeAt !== undefined) {
    // Warm the trail up, then hold one frame.
    for (let k = 40; k >= 0; k--) frame(performance.now() - k * 16, Math.max(0, opts.freezeAt - k * 0.002));
  } else {
    timer = setTimeout(launch, FIRST_AFTER_MS);
  }

  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    for (const d of disposables) d.dispose();
    renderer.dispose();
  };
}

/** A soft round glow with a star cross, for the sparkles. */
function makeSparkTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,236,170,0.9)');
  grad.addColorStop(1, 'rgba(255,200,80,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(31, 6, 2, 52);
  g.fillRect(6, 31, 52, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

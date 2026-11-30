// Dominó Infinito — desenhe trilhas de dominó no chão (AR) e derrube tudo.
import * as THREE from 'three';
import { createCore } from './ar-core.js';
import { createPhysics } from './physics.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';

const $ = id => document.getElementById(id);
const UP = new THREE.Vector3(0, 1, 0);

/* ---------- ilustração da capa ---------- */
(() => {
  const g = $('row'); let s = '';
  for (let i = 0; i < 15; i++) {
    const x = 26 + i * 25, t = Math.max(0, Math.min(1, (i - 4) / 6));
    const ang = i < 5 ? 62 - i * 3 : i < 11 ? 48 * (1 - t) : 0;
    const h = 52 + i * 2.2, w = 12 + i * 0.4, hue = (i * 24 + 320) % 360;
    s += `<g transform="translate(${x} ${150 - i * 1.5}) rotate(${ang})"><rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="3" fill="hsl(${hue} 85% 62%)"/><rect x="${-w / 2}" y="${-h}" width="${w * 0.32}" height="${h}" rx="2" fill="#fff" opacity=".18"/></g>`;
  }
  g.innerHTML = s;
})();

/* ---------- opções ---------- */
const opt = { grow: false, palette: 'rainbow' };
$('szN').onclick = () => { opt.grow = false; $('szN').setAttribute('aria-pressed', true); $('szG').setAttribute('aria-pressed', false); };
$('szG').onclick = () => { opt.grow = true; $('szN').setAttribute('aria-pressed', false); $('szG').setAttribute('aria-pressed', true); };
document.querySelectorAll('[data-pal]').forEach(b => b.onclick = () => {
  opt.palette = b.dataset.pal;
  document.querySelectorAll('[data-pal]').forEach(o => o.setAttribute('aria-pressed', o === b));
});
try { const best = +localStorage.getItem('domino-best'); if (best) { $('best').hidden = false; $('best').textContent = `Recorde: ${best} peças derrubadas de uma vez`; } } catch (_) {}

/* ---------- núcleo ---------- */
const core = createCore({
  canvas: $('c'), overlay: $('hud'), accent: 0xff5fa2,
  background: 0x15132a, wall: 0x2b2752, floorTone: '#6b5646', tableTone: 0x6e4529,
  previewCam: { pos: [0.15, 1.25, 1.85], target: [0, 0.35, 0.45] },
});
const phys = await createPhysics(core, { lengthUnit: 0.05, dt: 1 / 180, iterations: 6, friction: 0.65 });
const { RAPIER, world } = phys;
$('go').textContent = 'Começar em AR';
$('demo').disabled = false;

/* ---------- dominós ---------- */
const BASE = { h: 0.075, w: 0.036, t: 0.0115 };
const SP = 0.56;               // distância entre centros (fração da altura)
const GROW = 1.032, MAXS = 4.2, MAXTURN = 0.36, MAXN = 900;
const geo = new RoundedBoxGeometry(BASE.t, BASE.h, BASE.w, 2, 0.0016);
const mat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.0 });
const mesh = new THREE.InstancedMesh(geo, mat, MAXN);
mesh.count = 0; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
mesh.setColorAt(0, new THREE.Color()); // cria o atributo de cor
core.scene.add(mesh);

// fantasma: mostra onde a próxima peça cairia
const ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
ghost.visible = false; core.scene.add(ghost);

const D = [];                  // {body, pos, quat, s, dir, stroke, hit}
let strokeId = 0, state = 'build', cursor = null, drawing = false;
let tRun = 0, lastHit = 0, hits = 0, timeScale = 1, finished = false;
const grid = new Map();
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();

function gkey(x, z) { return Math.floor(x / 0.05) + ',' + Math.floor(z / 0.05); }
function gridAdd(i) { const d = D[i], k = gkey(d.pos.x, d.pos.z); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i); }
function tooClose(p, s, ignoreFrom) {
  const r = 0.62 * BASE.h * s;
  const ix = Math.floor(p.x / 0.05), iz = Math.floor(p.z / 0.05), span = Math.ceil(r / 0.05);
  for (let x = -span; x <= span; x++) for (let z = -span; z <= span; z++) {
    const a = grid.get((ix + x) + ',' + (iz + z)); if (!a) continue;
    for (const i of a) {
      if (i >= ignoreFrom) continue;
      const d = D[i]; if (Math.abs(d.pos.y - p.y) > 0.05) continue;
      if (Math.hypot(d.pos.x - p.x, d.pos.z - p.z) < Math.max(r, 0.62 * BASE.h * d.s)) return true;
    }
  }
  return false;
}
function colorFor(i) {
  if (opt.palette === 'neon') return col.set([0xff2bd6, 0x00e5ff, 0xfff200, 0x7cff3a, 0xff7a00][Math.floor(i / 3) % 5]);
  if (opt.palette === 'wood') return col.setHSL(0.075 + 0.02 * Math.sin(i * 1.7), 0.45 + 0.1 * Math.sin(i * 0.9), 0.42 + 0.12 * Math.sin(i * 2.3 + 1));
  return col.setHSL((i * 0.0125) % 1, 0.92, 0.5);
}
function yawQuat(dir) { return new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-dir.z, dir.x)); }

function place(pos, dir, s, stroke) {
  if (D.length >= MAXN) { hint('Chegou ao limite de ' + MAXN + ' peças. Toque em Derrubar!'); return false; }
  const h = BASE.h * s;
  if (core.mode === 'ar') core.surfaces.fill(pos.x, pos.z, 0.03 * s, 0.03 * s, pos.y);
  const quat = yawQuat(dir);
  const center = { x: pos.x, y: pos.y + h / 2 + 0.0004, z: pos.z };
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(center.x, center.y, center.z).setRotation(quat)
    .setCanSleep(true).setSleeping(true).setAngularDamping(0.05));
  world.createCollider(RAPIER.ColliderDesc.cuboid(BASE.t * s / 2, h / 2, BASE.w * s / 2)
    .setDensity(750).setFriction(0.42).setRestitution(0.02), body);
  const i = D.length;
  D.push({ body, pos: pos.clone(), center: new THREE.Vector3(center.x, center.y, center.z), quat, s, dir: dir.clone(), stroke, hit: false });
  m4.compose(v3.set(center.x, center.y, center.z), quat, sc.setScalar(s));
  mesh.setMatrixAt(i, m4); mesh.setColorAt(i, colorFor(i));
  mesh.count = D.length; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  gridAdd(i);
  core.audio.tick(1800 + (i % 7) * 90, 0.08);
  if (i % 3 === 0) core.buzz(4);
  return true;
}

function surfaceY(p, refY) {
  if (core.mode === 'ar') return refY;
  return core.surfaces.heightAt(p.x, p.z, refY + 0.02);
}

/* desenho com o dedo */
function onDown(p) {
  if (state !== 'build' || !p.hit) return;
  const hp = p.hit.point;
  const last = D[D.length - 1];
  if (last && Math.hypot(hp.x - last.pos.x, hp.z - last.pos.z) < 0.09 * last.s + 0.06 && Math.abs(hp.y - last.pos.y) < 0.05) {
    cursor = { pos: last.pos.clone(), dir: last.dir.clone(), s: last.s, has: true, stroke: last.stroke, startIdx: D.length, cont: true };
  } else {
    cursor = { pos: new THREE.Vector3(hp.x, surfaceY(hp, hp.y), hp.z), dir: null, s: 1, has: false, stroke: ++strokeId, startIdx: D.length };
  }
  drawing = true;
}
function feed(target) {
  for (let guard = 0; guard < 24 && cursor; guard++) {
    const spacing = SP * BASE.h * cursor.s;
    const to = new THREE.Vector3(target.x - cursor.pos.x, 0, target.z - cursor.pos.z);
    const dist = to.length();
    if (!cursor.has) {
      if (dist < spacing * 0.7) return;
      cursor.dir = to.normalize();
      if (!tooClose(cursor.pos, cursor.s, D.length)) place(cursor.pos, cursor.dir, cursor.s, cursor.stroke);
      cursor.has = true; continue;
    }
    if (dist < spacing) return;
    to.normalize();
    let ang = Math.atan2(cursor.dir.x * to.z - cursor.dir.z * to.x, cursor.dir.x * to.x + cursor.dir.z * to.z);
    ang = THREE.MathUtils.clamp(ang, -MAXTURN, MAXTURN);
    const nd = cursor.dir.clone().applyAxisAngle(UP, -ang).normalize();
    const ns = opt.grow ? Math.min(cursor.s * GROW, MAXS) : cursor.s;
    const np = cursor.pos.clone().addScaledVector(nd, spacing);
    np.y = surfaceY(np, target.y);
    cursor.dir = nd; cursor.pos = np; cursor.s = ns;
    if (Math.abs(np.y - target.y) > 0.04 && core.mode !== 'ar') continue;     // saiu da superfície
    if (tooClose(np, ns, cursor.cont ? D.length - 3 : Math.max(cursor.startIdx, D.length - 3))) continue;
    if (!place(np, nd, ns, cursor.stroke)) { drawing = false; return; }
  }
}
function onMove(p) { if (drawing && state === 'build' && p.hit) feed(p.hit.point); }
function onUp() { if (drawing) { drawing = false; cursor = null; updateUI(); refocus(); } }
core.on('down', onDown).on('move', onMove).on('up', onUp).on('cancel', onUp);
core.on('tap', p => { if (state === 'run') pushAt(p.ray); });

/* espiral automática */
function spiral() {
  if (state !== 'build') return;
  let c = core.aim.ok ? core.aim.point.clone() : null;
  if (!c && core.mode === 'preview') c = new THREE.Vector3(0, 0, 0.9);
  if (!c) return hint('Aponte para o chão até aparecer o círculo, e toque em Espiral.');
  const onTable = core.mode === 'preview' && c.y > 0.5;
  let rMax = core.mode === 'ar' ? 0.42 : 0.5;
  if (onTable) { c.x = THREE.MathUtils.clamp(c.x, -0.33, 0.33); c.z = 0; rMax = 0.35; }
  const h = BASE.h, b = 1.3 * h / (2 * Math.PI), r0 = 2.3 * h;
  if (core.mode === 'ar') core.surfaces.fill(c.x, c.z, rMax + 0.04, rMax + 0.04, c.y);
  const stroke = ++strokeId;
  let th = (rMax - r0) / b, n = 0;
  while (th > 0 && D.length < MAXN) {
    const r = r0 + b * th;
    const p = new THREE.Vector3(c.x + Math.cos(th) * r, c.y, c.z + Math.sin(th) * r);
    // tangente no sentido de θ decrescente (de fora para dentro)
    const dx = b * Math.cos(th) - r * Math.sin(th), dz = b * Math.sin(th) + r * Math.cos(th);
    const dir = new THREE.Vector3(-dx, 0, -dz).normalize();
    if (!tooClose(p, 1, D.length - 2)) place(p, dir, 1, stroke);
    th -= SP * h / Math.hypot(r, b); n++;
  }
  updateUI(); refocus();
}

/* derrubar */
function topple() {
  if (!D.length || state !== 'build') return;
  state = 'run'; finished = false; tRun = performance.now(); lastHit = tRun; hits = 0;
  const firstOf = new Map();
  for (const d of D) if (!firstOf.has(d.stroke)) firstOf.set(d.stroke, d);
  const first = D[0];
  pushDomino(first, first.dir, 0.55);
  // também empurra o começo de trilhas que não começam encostadas em outra
  for (const d of firstOf.values()) {
    if (d === first) continue;
    let near = false;
    for (const o of D) { if (o.stroke === d.stroke) continue; if (o.pos.distanceTo(d.pos) < 0.09 * Math.max(o.s, d.s)) { near = true; break; } }
    if (!near) pushDomino(d, d.dir, 0.55);
  }
  core.surfaces.setDotsOpacity(0.18);
  updateUI();
  hint('');
}
function pushDomino(d, dir, speed) {
  const b = d.body; b.wakeUp();
  const h = BASE.h * d.s, m = b.mass();
  const t = b.translation();
  b.applyImpulseAtPoint({ x: dir.x * m * speed, y: 0, z: dir.z * m * speed }, { x: t.x, y: t.y + h * 0.42, z: t.z }, true);
}
function pushAt(ray) {
  const r = new RAPIER.Ray(ray.origin, ray.direction);
  const hit = world.castRay(r, 6, true);
  if (!hit) return;
  const body = hit.collider.parent(); if (!body || !body.isDynamic()) return;
  const d = D.find(o => o.body === body); if (!d) return;
  const dir = new THREE.Vector3(ray.direction.x, 0, ray.direction.z).normalize();
  pushDomino(d, dir, 0.6);
  if (finished) { finished = false; $('over').hidden = true; lastHit = performance.now(); }
}

/* levantar de novo */
function standUp() {
  for (let i = 0; i < D.length; i++) {
    const d = D[i], b = d.body;
    b.setTranslation(d.center, false); b.setRotation(d.quat, false);
    b.setLinvel({ x: 0, y: 0, z: 0 }, false); b.setAngvel({ x: 0, y: 0, z: 0 }, false);
    b.sleep(); d.hit = false;
    m4.compose(d.center, d.quat, sc.setScalar(d.s)); mesh.setMatrixAt(i, m4);
  }
  mesh.instanceMatrix.needsUpdate = true;
  state = 'build'; finished = false; $('over').hidden = true;
  core.surfaces.setDotsOpacity(0.5);
  core.audio.whoosh(0.25);
  updateUI();
}
function clearAll() {
  for (const d of D) world.removeRigidBody(d.body);
  D.length = 0; grid.clear(); mesh.count = 0; state = 'build'; finished = false; $('over').hidden = true;
  core.surfaces.setDotsOpacity(0.5);
  updateUI();
}
function undo() {
  if (!D.length || state !== 'build') return;
  const s = D[D.length - 1].stroke;
  while (D.length && D[D.length - 1].stroke === s) world.removeRigidBody(D.pop().body);
  grid.clear(); for (let i = 0; i < D.length; i++) gridAdd(i);
  mesh.count = D.length; updateUI(); refocus();
}
function refocus() {
  if (!D.length) return;
  const box = new THREE.Box3(); for (const d of D) box.expandByPoint(d.pos);
  box.getCenter(core.focus);
}

/* ---------- loop ---------- */
const tilt = new THREE.Vector3();
core.on('frame', (dt) => {
  if (state === 'run') {
    phys.step(dt, timeScale, 6);
    const now = performance.now();
    for (let i = 0; i < D.length; i++) {
      const d = D[i], b = d.body;
      if (!d.hit) {
        if (b.isSleeping()) continue;
        const w = b.angvel();
        if (w.x * w.x + w.y * w.y + w.z * w.z < 1.2) continue;
        d.hit = true; hits++; lastHit = now;
        core.audio.clack(d.s, 0.32);
        if (hits % 2 === 0) core.buzz(5);
      }
      const t = b.translation(), r = b.rotation();
      m4.compose(v3.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), sc.setScalar(d.s));
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    $('count').textContent = `${hits} / ${D.length}`;
    if (!finished && now - lastHit > 1700 / timeScale) finish();
  }
  // fantasma da próxima peça
  ghost.visible = false;
  if (state === 'build' && !drawing && core.aim.ok && core.mode === 'ar' && D.length === 0) {
    ghost.visible = true;
    ghost.position.copy(core.aim.point); ghost.position.y += BASE.h / 2;
    const dir = new THREE.Vector3(core.camDir.x, 0, core.camDir.z).normalize();
    ghost.quaternion.copy(yawQuat(dir));
  }
  if (core.mode === 'ar' && state === 'build') scanHint();
});
let scanned = false;
function scanHint() {
  if (!scanned && core.surfaces.count > 25) { scanned = true; hint('Agora arraste o dedo pelo chão para enfileirar dominós.'); }
}
function finish() {
  finished = true;
  const secs = ((lastHit - tRun) / 1000) * timeScale;
  const all = hits === D.length;
  $('resTitle').textContent = all ? 'Todas caíram!' : hits > D.length * 0.8 ? 'Que cascata!' : 'Travou no caminho';
  $('final').textContent = `${hits} de ${D.length} peças caíram em ${secs.toFixed(1).replace('.', ',')} s.` + (all ? '' : ' Toque numa peça em pé para empurrá-la.');
  $('over').hidden = false;
  if (all && D.length >= 20) { banner('Perfeito!'); core.audio.chime([0, 4, 7, 12], 660, 0.18); }
  try {
    const best = +localStorage.getItem('domino-best') || 0;
    if (hits > best) { localStorage.setItem('domino-best', hits); }
  } catch (_) {}
}

/* ---------- interface ---------- */
let hintTimer = 0;
function hint(s, ms = 0) {
  clearTimeout(hintTimer);
  $('hintText').textContent = s; $('hint').classList.toggle('off', !s);
  if (s && ms) hintTimer = setTimeout(() => $('hint').classList.add('off'), ms);
}
function banner(s) { const b = $('banner'); b.textContent = s; b.classList.add('show'); setTimeout(() => b.classList.remove('show'), 1500); }
function updateUI() {
  const run = state === 'run';
  $('barBuild').hidden = run; $('barRun').hidden = !run;
  $('topple').disabled = D.length < 2;
  $('undo').disabled = !D.length; $('clear').disabled = !D.length;
  if (!run) $('count').textContent = `${D.length} ${D.length === 1 ? 'peça' : 'peças'}`;
  $('slowTag').hidden = timeScale === 1;
}
function setSlow(on) { timeScale = on ? 0.25 : 1; $('slow').setAttribute('aria-pressed', on); $('slowTag').hidden = !on; }

$('topple').onclick = topple;
$('undo').onclick = undo;
$('clear').onclick = clearAll;
$('spiral').onclick = spiral;
$('slow').onclick = () => setSlow(timeScale === 1);
$('reset2').onclick = standUp;
$('again').onclick = () => { standUp(); };
$('replaySlow').onclick = () => { standUp(); setSlow(true); setTimeout(topple, 350); };
$('fresh').onclick = () => { clearAll(); setSlow(false); };
$('exit').onclick = () => core.exit();

function enter(mode) {
  clearAll(); setSlow(false);
  $('start').hidden = true; $('hud').hidden = false;
  scanned = false;
  if (mode === 'ar') hint('Aponte para o chão e mova o celular devagar. Os pontinhos rosa mostram onde dá para enfileirar.');
  else hint('Arraste no chão ou na mesa para enfileirar dominós. Botão direito (ou dois dedos) gira a câmera.', 9000);
  core.focus.set(0, mode === 'ar' ? core.surfaces.floorY : 0.2, mode === 'ar' ? 0 : 0.5);
  updateUI();
}
core.on('enter', enter);
core.on('exit', () => { clearAll(); $('hud').hidden = true; $('start').hidden = false; });
// primeira posição de foco no AR: onde o usuário mira
core.on('frame', () => { if (core.mode === 'ar' && !D.length && core.aim.ok) core.focus.lerp(core.aim.point, 0.05); });

$('go').onclick = async () => {
  const r = await core.startAR();
  if (!r.ok) note('Não deu para abrir o AR neste aparelho. Confira se o Google Play Services para AR está instalado.', true);
};
$('demo').onclick = () => core.startPreview();
function note(s, warn) { $('note').textContent = s; $('note').classList.toggle('warn', !!warn); }

if (!window.isSecureContext) { note('Abra esta página por um endereço https para usar o AR.', true); }
else if (!navigator.xr) { note('Este navegador não tem WebXR. Use o Chrome em um Android compatível com ARCore, ou teste sem câmera.', true); }
else navigator.xr.isSessionSupported('immersive-ar').then(ok => {
  $('go').disabled = !ok;
  if (!ok) note('Este aparelho não suporta AR no navegador. Use o Chrome em um Android com ARCore, ou teste sem câmera.', true);
}).catch(() => {});

window.__domino = { core, phys, D, topple, spiral, standUp, get state() { return state; }, get hits() { return hits; } };

// physics.js — Rapier (WASM) ligado ao mapa de superfícies do ar-core.
// O chão é um bloco fixo na altura estimada do piso; cada célula de superfície
// vira uma pequena caixa presa a um corpo cinemático (que pode tremer).
import RAPIER from './vendor/rapier.es.js';

export { RAPIER };

export async function createPhysics(core, { lengthUnit = 0.05, dt = 1 / 120, iterations = 8, friction = 0.7, stiffness = 0 } = {}) {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const ip = world.integrationParameters;
  ip.dt = dt;
  ip.lengthUnit = lengthUnit;
  ip.numSolverIterations = iterations;
  // contatos mais rígidos: o padrão (30 Hz) deixa pilhas de peças pequenas afundarem e tombarem
  if (stiffness) ip.contact_natural_frequency = stiffness;
  const queue = new RAPIER.EventQueue(true);

  let ground = null, floor = null;
  const shake = { on: false, t: 0, amp: 0.004, freq: 8 };

  function buildGround() {
    if (ground) world.removeRigidBody(ground);
    if (floor) world.removeRigidBody(floor);
    ground = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, core.surfaces.floorY, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(friction).setRestitution(0.15), floor);
    for (const b of core.surfaces.boxes()) addBox(b);
  }
  function addBox(b) {
    if (!ground) return;
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.h[0], b.h[1], b.h[2]).setTranslation(b.c[0], b.c[1], b.c[2]).setFriction(friction).setRestitution(0.1), ground);
  }
  core.surfaces.on('box', addBox);
  core.surfaces.on('floor', y => { floor?.setTranslation({ x: 0, y, z: 0 }, true); });
  core.surfaces.on('reset', () => buildGround());
  buildGround();

  let acc = 0;
  const hooks = { before: [], after: [] };
  function step(frameDt, timeScale = 1, maxSteps = 5) {
    acc += Math.min(frameDt, 0.05) * timeScale;
    let n = 0;
    while (acc >= dt && n < maxSteps) {
      if (shake.on || shake.t > 0) {
        shake.t += dt;
        const k = shake.on ? Math.min(1, shake.t / 0.9) : Math.max(0, Math.min(1, shake.stopT / 0.9) - (shake.t - shake.stopT) * 6);
        if (!shake.on && k <= 0) { shake.t = 0; ground.setNextKinematicTranslation({ x: 0, y: 0, z: 0 }); }
        else {
          const w = shake.t * shake.freq * Math.PI * 2;
          ground.setNextKinematicTranslation({ x: Math.sin(w) * shake.amp * k, y: Math.abs(Math.sin(w * 1.7)) * shake.amp * 0.25 * k, z: Math.cos(w * 0.83) * shake.amp * 0.7 * k });
        }
      }
      for (const f of hooks.before) f(dt);
      world.step(queue);
      for (const f of hooks.after) f(dt, queue);
      n++; acc -= dt;
    }
    if (n === maxSteps) acc = 0;
    return n;
  }
  function startShake() { shake.on = true; shake.t = 0.0001; for (const b of bodies()) b.wakeUp(); }
  function stopShake() { if (!shake.on) return; shake.on = false; shake.stopT = shake.t; }
  function bodies() { const out = []; world.forEachRigidBody(b => { if (b.isDynamic()) out.push(b); }); return out; }
  function groundOffset() { return ground ? ground.translation() : { x: 0, y: 0, z: 0 }; }

  return { RAPIER, world, queue, step, hooks, shake, startShake, stopShake, groundOffset, rebuild: buildGround, get ground() { return ground; }, dt };
}

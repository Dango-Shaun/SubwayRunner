import assert from 'node:assert/strict';
import * as THREE from 'three';
import { snowLayout } from '../src/scene/snowSequence.js';
import { createShrineScenery } from '../src/scene/shrineScenery.js';
import { createWildlife } from '../src/scene/roadsideWildlife.js';

// No GPU needed: skip painting the canvas textures but exercise actual meshes.
const context = new Proxy({}, { get: () => () => context });
globalThis.document = { createElement: () => ({ getContext: () => context }) };
const build = createShrineScenery(32, createWildlife());
const lastSeen = new Map();
let gap = Infinity;
for (let block = 0; block < 24; block++) {
  const seen = new Set();
  for (let i = block * 24; i < block * 24 + 24; i++) {
    const id = snowLayout(i);
    if (lastSeen.has(id)) gap = Math.min(gap, i - lastSeen.get(id));
    lastSeen.set(id, i);
    seen.add(id);
  }
  assert.equal(seen.size, 24);
}
assert.ok(gap >= 16);
const names = new Set();
const p = new THREE.Vector3();
let nearest = Infinity;
for (const id of lastSeen.keys()) {
  let seed = 9001 + 3 * 2399 + id * 131;
  const view = build(id, () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  names.add(view.name);
  view.updateMatrixWorld(true);
  view.traverse(mesh => {
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      assert.ok(Number.isFinite(p.x + p.y + p.z), view.name);
      nearest = Math.min(nearest, Math.abs(p.x));
      assert.ok(Math.abs(p.x) >= 6.32, `${view.name} intrudes at ${p.toArray()}`);
    }
  });
  const site = view.getObjectByName('regional-landmark');
  if (!site) continue;
  const bounds = new THREE.Box3().setFromObject(site, true);
  assert.ok(bounds.min.z > -16 && bounds.max.z < 16, view.name);
  assert.ok(site.children.length <= 3, view.name);
}
assert.equal(names.size, 24);
console.log({ layouts: names.size, gap, nearest });

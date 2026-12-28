import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function createSceneryBatch() {
  const parts = new Map();

  function add(material, geometry, x, y, z) {
    geometry.translate(x, y, z);
    const key = `${material.id}:${geometry.index !== null}`;
    if (!parts.has(key)) parts.set(key, { material, geometry: [] });
    parts.get(key).geometry.push(geometry);
  }

  function box(material, x, y, z, width, height, depth, rotateY = 0) {
    add(material, new THREE.BoxGeometry(width, height, depth).rotateY(rotateY), x, y, z);
  }

  function post(material, x, y, z, top, base, height, sides = 8) {
    add(material, new THREE.CylinderGeometry(top, base, height, sides), x, y, z);
  }

  function beam(material, from, to, width, depth = width) {
    const start = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const length = start.distanceTo(end);
    const rotation = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), end.sub(start).normalize(),
    );
    const geometry = new THREE.BoxGeometry(width, length, depth)
      .applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation));
    start.addScaledVector(end, length * 0.5);
    add(material, geometry, start.x, start.y, start.z);
  }

  function finish(name) {
    const group = new THREE.Group();
    group.name = name;
    for (const { material, geometry } of parts.values()) {
      const combined = geometry.length === 1 ? geometry[0] : mergeGeometries(geometry);
      if (geometry.length > 1) for (const part of geometry) part.dispose();
      group.add(new THREE.Mesh(combined, material));
    }
    return group;
  }

  return { add, box, post, beam, finish };
}

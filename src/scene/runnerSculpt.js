import * as THREE from 'three';

export const TAU = 2 * Math.PI;

export function cloth(color, options = {}) {
  const { woven = false, finish = 'fabric', dye = '', ...properties } = options;
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.84, ...properties });
  material.customProgramCacheKey = () => `runner:${finish}:${woven}:${dye}`;
  material.onBeforeCompile = shader => {
    const physical = THREE.ShaderChunk.lights_physical_pars_fragment.replace('vec3 irradiance = dotNL * directLight.color;', `
      float diffuseStep = 0.25 * smoothstep(0.05, 0.15, dotNL)
        + 0.33 * smoothstep(0.29, 0.42, dotNL) + 0.42 * smoothstep(0.66, 0.80, dotNL);
      vec3 irradiance = mix(dotNL, diffuseStep, ${finish === 'skin' ? '0.27' : '0.63'}) * directLight.color;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', physical).replace('#include <opaque_fragment>', `
      vec3 runnerView = normalize(vViewPosition);
      float runnerEdge = 1.0 - clamp(dot(normal, runnerView), 0.0, 1.0);
      float runnerKey = smoothstep(-0.24, 0.38, dot(normal, normalize(vec3(-0.46, 0.72, 0.52))));
      vec3 runnerInk = diffuseColor.rgb * mix(vec3(0.74, 0.62, 0.72), vec3(1.13, 1.01, 0.92), runnerKey);
      outgoingLight = mix(outgoingLight, runnerInk, ${finish === 'skin' ? '0.24' : '0.16'});
      const vec3 edgeTint = vec3(0.17, 0.26, 0.38);
      outgoingLight += smoothstep(0.65, 0.99, runnerEdge) * (0.22 + 0.78 * runnerKey)
        * edgeTint * ${finish === 'hair' ? '0.55' : finish === 'skin' ? '0.12' : '0.28'};
      #include <opaque_fragment>
    `);
    if (woven || dye) {
      shader.vertexShader = 'varying vec3 fabricPosition;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfabricPosition = position;');
      shader.fragmentShader = 'varying vec3 fabricPosition;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        ${dye}
        vec3 clothThread = sin(fabricPosition * vec3(524.0, 668.0, 509.0));
        float weaveVisibility = 1.0 - smoothstep(0.6, 4.0, length(fwidth(fabricPosition)) * 520.0);
        float slub = sin(fabricPosition.x * 45.0 + sin(fabricPosition.y * 52.0 + fabricPosition.z * 27.0)) * 0.021;
        diffuseColor.rgb *= 1.0 + slub + weaveVisibility * clothThread.x * clothThread.y * clothThread.z * 0.062;
      `);
    }
  };
  return material;
}

export function dyeColor(color) {
  return `vec3(${new THREE.Color(color).toArray().map(channel => channel.toFixed(4)).join(', ')})`;
}

export function group(parent, x = 0, y = 0, z = 0, name = '') {
  const result = new THREE.Group();
  result.name = name;
  result.position.set(x, y, z);
  parent.add(result);
  return result;
}

export function bone(parent, x, y, z = 0, name = '') {
  const joint = new THREE.Bone();
  joint.position.set(x, y, z);
  joint.name = name;
  parent.add(joint);
  return joint;
}

export function part(parent, geometry, material, x = 0, y = 0, z = 0) {
  if (material.vertexColors && !geometry.hasAttribute('color')) {
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 3).fill(1), 3));
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

export function oval(parent, material, x, y, z, rx, ry, rz) {
  const mesh = part(parent, new THREE.SphereGeometry(1, 16, 12), material, x, y, z);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

export function surface(rows, sides, sample) {
  const points = [];
  const colors = [];
  const indices = [];
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < sides; i++) {
      const [x, y, z, shade = 1] = sample(row, i * TAU / sides);
      points.push(x, y, z);
      if (Array.isArray(shade)) colors.push(...shade);
      else colors.push(shade, shade, shade);
      if (row === rows - 1) continue;
      const a = row * sides + i;
      const b = row * sides + (i + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// Each ring defines height, width, depth and the front-to-back center.
function loftGeometry(rings, shape, sides) {
  return surface(rings.length, sides, (row, angle) => {
    const [height, width, depth, center = 0, shade = 1, pleat = 0] = rings[row];
    const sx = Math.sin(angle);
    const sz = Math.cos(angle);
    const pleating = Math.cos(angle * 18) * pleat;
    return [Math.sign(sx) * Math.abs(sx) ** shape * (width + pleating), height,
      Math.sign(sz) * Math.abs(sz) ** shape * (depth + pleating) + center, shade + pleating * 2];
  });
}

export function loft(parent, material, rings, x = 0, y = 0, z = 0, shape = 1, sides = 20) {
  return part(parent, loftGeometry(rings, shape, sides), material, x, y, z);
}

export function jointLoft(joint, bend, material, rings, blend, shape, sides) {
  const geometry = loftGeometry(rings, shape, sides);
  const position = geometry.getAttribute('position');
  const indices = [];
  const weights = [];
  for (let index = 0; index < position.count; index++) {
    const lower = 1 - THREE.MathUtils.smoothstep(position.getY(index), bend.position.y - blend, bend.position.y + blend);
    indices.push(0, 1, 0, 0);
    weights.push(1 - lower, lower, 0, 0);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  joint.add(mesh);
  joint.updateWorldMatrix(true, true);
  mesh.bind(new THREE.Skeleton([joint, bend]));
  return mesh;
}

export function thread(parent, material, points, radius, radialSegments = 6) {
  const path = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  return part(parent, new THREE.TubeGeometry(path, points.length * 3, radius, radialSegments), material);
}

// A tapering, continuous cross section for hair, ribbons and other soft accessories.
export function strand(parent, material, points, widths, depths, twist = 0) {
  const vectors = points.map(point => new THREE.Vector3(...point));
  // Start at the tip so the loft follows the same winding as an upright volume.
  const path = new THREE.CatmullRomCurve3(vectors.reverse());
  const rows = 18;
  const dimensions = (value, list) => {
    const distance = (1 - value) * (list.length - 1);
    const index = Math.floor(distance);
    return THREE.MathUtils.lerp(list[index], list[Math.min(index + 1, list.length - 1)], distance - index);
  };
  const geometry = surface(rows, 20, (row, angle) => {
    const t = row / (rows - 1);
    const center = path.getPoint(t);
    const tangent = path.getTangent(t);
    const side = new THREE.Vector3(tangent.y, -tangent.x, 0).normalize().applyAxisAngle(tangent, twist * t);
    const forward = side.clone().cross(tangent).normalize();
    const groove = 1 + 0.05 * Math.sin(angle * 7 + t * 1.7);
    center.addScaledVector(side, Math.sin(angle) * dimensions(t, widths) * groove);
    center.addScaledVector(forward, Math.cos(angle) * dimensions(t, depths) * groove);
    const shade = 0.71 + 0.25 * t + Math.cos(angle * 5 + t * 0.7) * 0.057;
    return [center.x, center.y, center.z, shade];
  });
  return part(parent, geometry, material);
}

export function ellipse(parent, material, width, height, depth, x, y, z) {
  const ring = part(parent, new THREE.TorusGeometry(1, depth, 8, 32), material, x, y, z);
  ring.scale.set(width, height, Math.min(width, height));
  return ring;
}

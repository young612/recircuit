import * as THREE from "three";

/*
  Outlines for every part, so shapes read clearly on the dark stage (like a technical drawing):
  - edge lines: hard edges and open rims (EdgesGeometry), a fine light hairline
  - silhouette: an "inverted hull" (the mesh pushed out along its normals, drawn back-face only),
    which leaves a thin outline around the part's outer shape from any angle
  Returns the materials so the caller can fade outlines along with their part.
*/

export function hullMaterial(color: string, thickness: number) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 1 }, thickness: { value: thickness } },
    vertexShader: `
      uniform float thickness;
      void main() {
        vec3 p = position + normalize(normal) * thickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float opacity;
      void main() { gl_FragColor = vec4(color, opacity); }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });
}

export interface Outlines { edge: THREE.LineBasicMaterial; hull: THREE.ShaderMaterial }

export function addOutlines(group: THREE.Object3D, thickness: number): Outlines {
  const edge = new THREE.LineBasicMaterial({ color: "#a3a3ab", transparent: true, opacity: 0.32, depthWrite: false });
  const hull = hullMaterial("#8a8a92", thickness);
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || m.userData.noOutline) return;
    if ((m.material as THREE.Material).type === "MeshBasicMaterial") return; // screens, decals, slots
    meshes.push(m);
  });
  for (const m of meshes) {
    const verts = m.geometry.attributes.position?.count ?? 0;
    if (!m.userData.hullOnly) {
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 32), edge);
      lines.raycast = () => {};
      m.add(lines);
    }
    if (verts > 120) { // main shapes only: the silhouette on tiny details is just noise
      const h = new THREE.Mesh(m.geometry, hull);
      h.raycast = () => {};
      h.userData.noOutline = true;
      m.add(h);
    }
  }
  return { edge, hull };
}

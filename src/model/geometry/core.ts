import * as THREE from 'three';

// 图纸坐标使用 mm，Three.js 场景使用 m。x 向北，y 向上，z 向东。
export const MM = 0.001;
export const DEG = Math.PI / 180;
export const V3 = THREE.Vector3;
export const V = (x: number, y: number, z: number) => new V3(x * MM, y * MM, z * MM);
export const EX = new V3(1, 0, 0);
export const EY = new V3(0, 1, 0);
export const EZ = new V3(0, 0, 1);
export const NZ = new V3(0, 0, -1);
export const FONT = '"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif';

// 杆件：单位长度的截面几何体，靠矩阵基向量定方向、拉伸长度
export function addMember(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, origin: THREE.Vector3, X: THREE.Vector3, Y: THREE.Vector3, Z: THREE.Vector3) {
  const m = new THREE.Mesh(geo, mat);
  m.matrixAutoUpdate = false;
  m.matrix.makeBasis(X, Y, Z).setPosition(origin);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

// 不给 zRef 时用于地面、展开投影及跨榀标注。给 zRef 时整体平移一榀，立柱仍竖直。
// 檩条及其连接件采用 purlin-placement 中的刚体变换。
export function ewMatrix(ew: { sa: number; ca: number }, zRef?: number) {
  const m = new THREE.Matrix4();
  if (zRef === undefined) m.set(1, 0, 0, 0, 0, 1, ew.sa, 0, 0, 0, ew.ca, 0, 0, 0, 0, 1);
  else m.makeTranslation(0, zRef * ew.sa * MM, zRef * (ew.ca - 1) * MM);
  return m;
}
export function ewPlace<T extends THREE.Object3D>(obj: T, ew: { sa: number; ca: number }, zRef?: number) {
  obj.matrixAutoUpdate = false;
  obj.updateMatrix();
  obj.matrix.premultiply(ewMatrix(ew, zRef));
  return obj;
}

// 重复零件共用几何和材质。小型连接件默认不参与整机取景。
export function instanced(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  matrices: THREE.Matrix4[],
  track: (mesh: THREE.InstancedMesh) => unknown,
) {
  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false; // 单个几何体的包围球无法覆盖所有实例。
  mesh.castShadow = true;
  mesh.userData.noBox = true;
  parent.add(mesh);
  track(mesh);
  return mesh;
}

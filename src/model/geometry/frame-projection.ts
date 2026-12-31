import { InstancedMesh, Matrix4 } from 'three';
import type { Object3D } from 'three';

// 保存榀位变换前后的位置。侧视使用原始位置，离开侧视恢复实际东西坡度。
// 只切换显示矩阵，不更改计算结果或型材几何。
export function captureFramePose(object: Object3D) {
  if (object instanceof InstancedMesh) return new Float32Array(object.instanceMatrix.array);
  return object.matrixAutoUpdate ? object.position.clone() : object.matrix.clone();
}

/** 保留展开姿态供侧视、垂直组件视图使用。每个实例单独定位，仍按原规格合批。 */
export function placeRoofMember(mesh: Object3D, frame?: Matrix4) {
  if (!frame) return;
  mesh.matrixAutoUpdate = false;
  const level = mesh.matrix.clone();
  mesh.matrix.premultiply(frame);
  mesh.matrixWorldNeedsUpdate = true;
  mesh.userData.frameDisplay = { level, sloped: mesh.matrix.clone(), flat: false, roof: true };
}

export function placeRoofInstances(mesh: InstancedMesh | undefined, frames: readonly (Matrix4 | undefined)[]) {
  if (!mesh || !frames.some(Boolean)) return;
  const level = captureFramePose(mesh);
  const pose = new Matrix4();
  frames.forEach((frame, i) => {
    if (!frame) return;
    mesh.getMatrixAt(i, pose);
    mesh.setMatrixAt(i, pose.premultiply(frame));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.frameDisplay = { level, sloped: captureFramePose(mesh), flat: false, roof: true };
}

export function setFlatFrameDisplay(root: Object3D, side: boolean, unfolded = false) {
  root.traverse(object => {
    const poses = object.userData.frameDisplay;
    const flat = side || (unfolded && !!poses?.roof);
    if (!poses || poses.flat === flat) return;
    const pose = flat ? poses.level : poses.sloped;
    if (object instanceof InstancedMesh && pose instanceof Float32Array) {
      (object.instanceMatrix.array as Float32Array).set(pose);
      object.instanceMatrix.needsUpdate = true;
    } else if (object.matrixAutoUpdate) object.position.copy(pose);
    else object.matrix.copy(pose);
    object.matrixWorldNeedsUpdate = true;
    poses.flat = flat;
  });
}

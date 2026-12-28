import { Box3, InstancedMesh, Matrix4, type BufferGeometry, type Object3D } from 'three';
import { createThreadedBoltShankGeometry } from '../model/geometry/bolt-geometry.ts';
import type { BoltShankSpec } from '../model/geometry/fastener-batcher.ts';

/** 节点只提交裁切盒内的螺杆，沿用原网格的材质、阴影和拉杆节点弱化逻辑。 */
export function createJointBoltThreads(model: Object3D, track: (geometry: BufferGeometry) => BufferGeometry) {
  const details = new Map<BufferGeometry, BufferGeometry>();
  const active: {
    mesh: InstancedMesh;
    geometry: BufferGeometry;
    count: number;
    matrices?: Float32Array;
  }[] = [];
  const local = new Matrix4(), world = new Matrix4(), box = new Box3();

  function apply(bounds: Box3) {
    model.updateWorldMatrix(true, true);
    model.traverseVisible(mesh => {
      if (!(mesh instanceof InstancedMesh)) return;
      const { geometry, count } = mesh;
      const spec: BoltShankSpec | undefined = geometry.userData.boltShank;
      if (!spec || spec.seat + spec.length <= spec.nutEnd) return;

      if (!geometry.boundingBox) geometry.computeBoundingBox();
      let kept = 0, matrices: Float32Array | undefined;
      for (let i = 0; i < count; i++) {
        mesh.getMatrixAt(i, local);
        box.copy(geometry.boundingBox!).applyMatrix4(world.multiplyMatrices(mesh.matrixWorld, local));
        if (!bounds.intersectsBox(box)) continue;
        // 就地压紧命中的实例。仅当需要移动时才备份，退出节点后恢复原始顺序。
        if (kept !== i) {
          matrices ??= new Float32Array(mesh.instanceMatrix.array);
          mesh.setMatrixAt(kept, local);
        }
        kept++;
      }
      active.push({ mesh, geometry, count, matrices });
      mesh.count = kept;
      if (!kept) return;
      if (matrices) mesh.instanceMatrix.needsUpdate = true;
      let detail = details.get(geometry);
      if (!detail) {
        detail = track(createThreadedBoltShankGeometry(spec, spec.seat, spec.nutEnd));
        details.set(geometry, detail);
      }
      mesh.geometry = detail;
    });
  }

  function restore() {
    for (const { mesh, geometry, count, matrices } of active) {
      mesh.geometry = geometry;
      mesh.count = count;
      if (matrices) {
        mesh.instanceMatrix.set(matrices);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    active.length = 0;
  }

  return { apply, restore };
}

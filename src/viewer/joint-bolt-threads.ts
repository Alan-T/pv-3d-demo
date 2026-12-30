import { Box3, InstancedMesh, Matrix4, type BufferGeometry, type Object3D } from 'three';
import { createThreadedBoltShankGeometry } from '../model/geometry/bolt-geometry.ts';
import { MM } from '../model/geometry/core.ts';
import type { BoltShankSpec } from '../model/geometry/fastener-batcher.ts';

/** 节点只提交裁切盒内的螺杆，沿用原网格的材质、阴影和拉杆节点弱化逻辑。 */
export function createJointBoltThreads(model: Object3D, track: (geometry: BufferGeometry) => BufferGeometry) {
  const details = new Map<string, BufferGeometry>();
  const active: {
    mesh: InstancedMesh;
    geometry: BufferGeometry;
    count: number;
    matrices?: Float32Array;
  }[] = [];
  const local = new Matrix4(), world = new Matrix4(), shift = new Matrix4(), box = new Box3();

  function apply(bounds: Box3) {
    model.updateWorldMatrix(true, true);
    model.traverseVisible(mesh => {
      if (!(mesh instanceof InstancedMesh)) return;
      const { geometry, count } = mesh;
      const spec: BoltShankSpec | undefined = geometry.userData.boltShank;
      if (!spec) return;

      if (!geometry.boundingBox) geometry.computeBoundingBox();
      // 光杆已包含承压面偏移。全牙几何从零开始，偏移转入实例矩阵以便同规格共用。
      shift.makeTranslation(0, 0, spec.seat * MM);
      const selected: number[] = [];
      for (let i = 0; i < count; i++) {
        mesh.getMatrixAt(i, local);
        box.copy(geometry.boundingBox!).applyMatrix4(world.multiplyMatrices(mesh.matrixWorld, local));
        if (!bounds.intersectsBox(box)) continue;
        local.multiply(shift).toArray(selected, selected.length);
      }
      // 仅备份即将覆盖的实例，退出节点后原样恢复。
      const array = mesh.instanceMatrix.array as Float32Array;
      const matrices = selected.length ? array.slice(0, selected.length) : undefined;
      active.push({ mesh, geometry, count, matrices });
      mesh.count = selected.length / 16;
      if (!mesh.count) return;
      array.set(selected);
      mesh.instanceMatrix.needsUpdate = true;
      const key = `${spec.diameter}:${spec.length}`;
      let detail = details.get(key);
      if (!detail) {
        detail = track(createThreadedBoltShankGeometry(spec));
        details.set(key, detail);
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

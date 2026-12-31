import type { BufferGeometry, Material, Matrix4, Object3D, Vector3 } from 'three';
import { addMember, instanced } from '../geometry/core.ts';
import { createPlateAssembly, type PlateSegmentSpec } from '../geometry/plate-geometry.ts';

type Track = <T extends { dispose(): void }>(resource: T) => T;

/** 同一轮组装内，按规格或开口角度复用板件。单件保留节点信息，成排安装的板件合批。 */
export class PlatePart<Key> {
  private readonly geometries = new Map<Key, BufferGeometry>();

  constructor(
    private readonly segments: (key: Key) => readonly PlateSegmentSpec[],
    private readonly material: Material,
    private readonly track: Track,
  ) {}

  geometryFor(key: Key) {
    let geometry = this.geometries.get(key);
    if (!geometry) {
      geometry = this.track(createPlateAssembly(this.segments(key)));
      this.geometries.set(key, geometry);
    }
    return geometry;
  }

  place(parent: Object3D, key: Key, origin: Vector3, x: Vector3, y: Vector3, z: Vector3) {
    return addMember(parent, this.geometryFor(key), this.material, origin, x, y, z);
  }

  placeInstances(parent: Object3D, key: Key, matrices: Matrix4[]) {
    if (matrices.length) return instanced(parent, this.geometryFor(key), this.material, matrices, this.track);
  }
}

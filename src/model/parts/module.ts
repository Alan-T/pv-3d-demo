import type { PartOptions, BuildContext } from '../part-types.ts';
import { EZ, V, MM, instanced } from '../geometry/core.ts';
import * as THREE from 'three';

/**
 * 光伏组件：沿坡 rows 块竖排，东西向 cols 列。
 * 螺栓固定时每块 4 颗 M8 安装螺栓（两根檩条 × 两条长边框），压在檩条上翼缘，螺母在翼缘下方。
 */
export class ModulePart {
  private readonly purlinSection;
  private readonly capMaterial;
  private readonly materials;
  private readonly track;

  constructor({
    purlinSection,
    moduleCapMaterial,
    modMats,
    track,
  }: PartOptions['module']) {
    this.purlinSection = purlinSection;
    this.capMaterial = moduleCapMaterial;
    this.materials = modMats;
    this.track = track;
  }

  /** 第 r 排组件在东西向 z 处的中心（组件厚度中面）。 */
  private center(c: BuildContext, r: number, z: number) {
    const { P, S, n } = c;
    const p = S.along(S.modStarts[r] + P.modL / 2);
    return V(p.x, p.y, z).addScaledVector(n, (S.hModBot + P.modT / 2) * MM);
  }

  build(c: BuildContext) {
    const { P, S, layout, u, n } = c;
    const modGeo = this.track(new THREE.BoxGeometry(P.modL * MM, P.modT * MM, P.modW * MM));
    const orientation = new THREE.Matrix4().makeBasis(u, n, EZ);
    const matrices: THREE.Matrix4[] = [];
    S.modStarts.forEach((_, r) => {
      const center = this.center(c, r, 0);
      for (let j = 0; j < layout.cols; j++) {
        const z = -layout.arrW / 2 + j * layout.pitchEW + P.modW / 2;
        matrices.push(orientation.clone().setPosition(center.x, center.y, z * MM));
      }
    });
    const modules = instanced(c.modules, modGeo, this.materials, matrices, this.track);
    if (modules) {
      modules.receiveShadow = true;
      modules.userData.noBox = false;
    }

    if (layout.clampSpec) return;
    const down = n.clone().negate();
    for (const [rail, along] of S.purlins.entries()) {
      const q = S.along(along);
      for (const { z, side, stack } of layout.moduleMounts) {
        // 从组件正面看，右上角位于本排高檩条与组件东侧边框的交点。
        const serrated = P.serratedWasher && rail % 2 === 1 && side === 1;
        const nutFace = V(q.x, q.y, z).addScaledVector(n, (S.hModBot - this.purlinSection.t) * MM);
        c.bolts.add(serrated ? 'moduleSerrated' : 'module', nutFace, down, u, stack);
      }
    }
  }

  /** 剖切面封口：东西向 z 处切到的那一列组件，每排补一块 组件长 × 厚 的截面；z 落在组件缝里时不补。 */
  cap(c: BuildContext, z: number, parent: THREE.Object3D) {
    const { P, layout } = c;
    const j = Math.floor((z + layout.arrW / 2) / layout.pitchEW);
    const z0 = -layout.arrW / 2 + j * layout.pitchEW;
    if (j < 0 || j >= layout.cols || z >= z0 + P.modW) return;
    const geo = this.track(new THREE.PlaneGeometry(P.modL * MM, P.modT * MM));
    c.S.modStarts.forEach((_, r) => {
      const mesh = new THREE.Mesh(geo, this.capMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeBasis(c.u, c.n, EZ).setPosition(this.center(c, r, z));
      parent.add(mesh);
    });
  }
}

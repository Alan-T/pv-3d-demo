import { MeshStandardMaterial, type BufferGeometry, type Material } from 'three';
import type { FrameJoints } from '../../domain/frame-joints.ts';
import { TUBE_THROUGH_ANGLES } from '../../domain/screw-pile.ts';
import { addMember, EX, EY, EZ, MM, V, V3 } from '../geometry/core.ts';
import { createPostHinge } from '../geometry/post-hinge.ts';
import { createDrilledTube, createPileSeal, createScrewFlight } from '../geometry/screw-pile.ts';
import type { BuildContext, PartOptions } from '../part-types.ts';
import { withJointRole } from '../joint-view-types.ts';

type Joint = FrameJoints['joints'][number];

/** 每排预制一套几何，各榀只平移。地面只分割可见性，不改变桩长和圆管插入深度。 */
export function createScrewPile({ joint, material, buriedMaterial, pileMaterial, pilePadMaterial, bracketMaterial, track }:
  PartOptions['post'] & { joint: Joint }) {
  const pile = joint.screwPile;
  if (!pile) return;
  const { x, top, bottom, ground, postSection, pileSection, postBottom, postTop, hinge, tipHeight, tipRadius, bladeStarts } = pile;
  const { blade: flight, pad: plate, seal: gasket } = pile.baseKit;
  const pileRadius = pileSection.d / 2;
  const { through, set } = pile.baseMount;
  const segments: { isPile: boolean; y: number; buried: boolean; geometry: BufferGeometry; material: Material }[] = [];
  function tube(isPile: boolean, start: number, end: number) {
    const cut = Math.min(end, Math.max(start, ground));
    for (const [y, high] of [[start, cut], [cut, end]]) {
      if (high <= y) continue;
      const buried = high <= ground;
      const holes = [{ y: through.y - y, angles: through.angles }, isPile
        ? { y: set.y - y, angles: set.angles }
        : { y: joint.top.y - y, angles: TUBE_THROUGH_ANGLES }];
      segments.push({
        isPile, y, buried,
        geometry: track(createDrilledTube(isPile ? pileSection : postSection, high - y, holes)),
        material: isPile ? pileMaterial : buried ? buriedMaterial : material,
      });
    }
  }
  tube(false, postBottom, postTop);
  tube(true, bottom + tipHeight, top);
  const tip = track(createDrilledTube(pileSection, tipHeight, [{ y: tipHeight / 2, angles: TUBE_THROUGH_ANGLES }],
    { footRadius: tipRadius }));
  const blade = track(createScrewFlight(pileRadius, flight));
  const seal = gasket && {
    geometry: track(createPileSeal(gasket)),
    material: track(new MeshStandardMaterial({ color: 0x393e42, roughness: 0.9 })),
  };
  const padRadius = through.seatRadius;
  // 加强板的展开宽度沿板厚中面量取。
  const pad = track(createDrilledTube({ d: padRadius * 2, t: plate.thickness }, plate.height,
    [{ y: plate.height / 2, angles: [0] }], { halfArc: plate.width / (pileRadius + padRadius) }));
  const padAxes = through.angles.map(angle => {
    const radial = new V3(Math.sin(angle), 0, Math.cos(angle));
    return { radial, tangent: EY.clone().cross(radial) };
  });
  const setAxes = set.angles.map(angle => new V3(-Math.sin(angle), 0, -Math.cos(angle)));
  const hingeGeometry = track(createPostHinge(hinge));

  return ({ model, buried, hw, u, n, bolts, S }: BuildContext, z: number) => {
    for (const piece of segments) {
      const mesh = addMember(piece.buried ? buried : model, piece.geometry, piece.material, V(x, piece.y, z), EX, EY, EZ);
      withJointRole(mesh, piece.isPile ? 'screw' : 'post').name = piece.isPile ? '螺旋桩' : '立柱';
    }
    withJointRole(addMember(buried, tip, pileMaterial, V(x, bottom, z), EX, EY, EZ), 'screw').name = '螺旋桩锥尖';
    for (const y of bladeStarts) {
      withJointRole(addMember(y < ground ? buried : model, blade, pileMaterial, V(x, y, z), EX, EY, EZ), 'screw').name = '螺旋桩叶片';
    }

    if (seal) withJointRole(addMember(hw, seal.geometry, seal.material, V(x, top, z), EX, EY, EZ), 'screw').name = '桩口橡胶垫圈';
    const padOrigin = V(x, through.y - plate.height / 2, z);
    for (const { radial, tangent } of padAxes) {
      withJointRole(addMember(hw, pad, pilePadMaterial, padOrigin, tangent, EY, radial), 'screw').name = '对穿孔加强板';
    }
    const axis = padAxes[0].radial;
    bolts.add('screwThrough', V(x, through.y, z).addScaledVector(axis, padRadius * MM), axis, EY, through.stack);
    for (const inward of setAxes) {
      const seat = V(x, set.y, z).addScaledVector(inward, -set.seatRadius * MM);
      bolts.add('screwSet', seat, inward, EY, set.stack);
    }

    const pivot = V(x, joint.top.y, z);
    withJointRole(addMember(hw, hingeGeometry, bracketMaterial, pivot, u, n, EZ), 'top').name = '铰链连接器';
    bolts.add(hinge.postBolt, pivot.clone().addScaledVector(EZ, joint.top.dz * MM), EZ, EY, joint.top.stack);
    for (const offset of hinge.beamOffsets) {
      const t = S.sections.beam.t;
      const seat = pivot.clone().addScaledVector(n, (hinge.pivotDepth + t) * MM).addScaledVector(u, offset * MM);
      bolts.add(hinge.beamBolt, seat, n, u, hinge.thickness + t);
    }
  };
}

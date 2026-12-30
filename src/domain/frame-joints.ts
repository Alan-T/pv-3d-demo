import { FIX, MOUNT_HOLE_RADIUS } from '../config/engineering-rules.ts';
import type { BeamTies } from './beam-tie-layout.ts';
import type { braceConnection, FramePoint } from './brace-layout.ts';
import type { MemberHole, MemberSections } from './design-types.ts';
import { pedestalLayout } from './concrete-pedestal.ts';
import type { PostSplice } from './pile-post-splice.ts';
import type { PostTieRow } from './post-tie-layout.ts';
import type { Solution } from './solve.ts';
import { BRACE_JOINT, braceConnectorPlates, getBraceConnectorPlate } from './specs/brace-connector-spec.ts';

type Brace = Solution['braceMembers'][number];
type MountRole = 'post' | 'front' | 'rear' | 'inner' | 'outer';
type Mount = FramePoint & { role: MountRole; plate: number; dz: number; stack: number };

/** 榀面内的安装点直接使用图纸 x、y 坐标。分装的两块板各自只取落在该板上的孔。 */
export function calculateBraceJoint(
  connection: ReturnType<typeof braceConnection>, first: Brace, opposite: Brace | null,
  postSection: MemberSections['postF'], plates = braceConnectorPlates, splice?: PostSplice,
) {
  const { side, yc, plateShift, split, singlePost } = connection;
  const { singleBack, singleBot, doubleBottomHalf, chamferY, slotW } = BRACE_JOINT;
  const paired = !!opposite;
  const doublePlate = paired && !split;
  const plate = getBraceConnectorPlate(paired, split, plates);
  const postBoltPitch: number = splice ? BRACE_JOINT.splicedPostBoltPitch : BRACE_JOINT.boltPitch;
  const slotLength: number = doublePlate ? BRACE_JOINT.slotLength.double : BRACE_JOINT.slotLength.single;
  const reach = doublePlate ? plate.width / 2 : plate.width - singleBack;
  const hh = plate.height / 2, yTop = yc + hh;
  const xc = connection.xc + (paired ? 0 : side * plateShift);
  const pileWebOffset = splice?.pileWebOffset ?? 0;
  const mounts: Mount[] = [];
  // dz 从柱腹板量至螺母侧承压面，螺栓贯穿相接的腹板及连接板。
  function addMount({ x, y }: FramePoint, role: MountRole, index: number, web: number) {
    mounts.push({ x, y, role, plate: index, dz: pileWebOffset - web, stack: web + plate.thickness });
  }
  const outlines = (split ? [side, -side] : [side]).map((direction, index): [number, number][] => {
    const center = split ? connection.xc + direction * plateShift : xc;
    const x = (delta: number) => center + direction * delta;
    for (const sign of [-1, 1]) {
      addMount({ x: center, y: yc + sign * postBoltPitch / 2 }, 'post', index, postSection.t + pileWebOffset);
    }
    return doublePlate
      ? [[x(-reach), yTop], [x(reach), yTop], [x(reach), yc + chamferY],
        [x(doubleBottomHalf), yc - hh], [x(-doubleBottomHalf), yc - hh], [x(-reach), yc + chamferY]]
      : [[x(-singleBack), yc - hh], [x(singleBot), yc - hh], [x(reach), yc + chamferY],
        [x(reach), yTop], [x(-singleBack), yTop]];
  });
  addMount(first.Q, singlePost ? 'front' : 'inner', 0, first.section.t);
  if (opposite) addMount(opposite.Q, singlePost ? 'rear' : 'outer', split ? 1 : 0, opposite.section.t);

  const segments = outlines.map((outline, index) => ({
    outline, thickness: plate.thickness,
    holes: mounts.filter(mount => mount.plate === index).map(({ x, y }) => ({ x, y, radius: slotW / 2, slotLength })),
  }));
  const dimensions = plate.name.replaceAll('*', '×');
  return {
    ...first, side, postSection, xc, yc, hh, yTop, split, o: opposite, pileWebOffset,
    postBoltPitch, slotLength, plateCount: segments.length, segments, mounts,
    spec: dimensions + (split ? '（两块）' : ''),
    specLabel: (doublePlate ? '双面 ' : '单面 ') + dimensions + (split ? '（每柱两块）' : ''),
    extent: reach + (split ? Math.abs(plateShift) : 0),
  };
}

export type BraceJoint = ReturnType<typeof calculateBraceJoint>;

/** 抱箍两端均锁紧，未装外撑的空耳也保留一套紧固件。 */
function hoopJoint(s: Solution, index: number, opposite: Brace | null): BraceJoint {
  const { postSection, hoop } = s.screwPiles![index];
  const { xc, yc, side } = s.connections[index];
  const first = s.braceMembers[index];
  const hh = hoop.height / 2;
  const mounts: Mount[] = [first, opposite].map((brace, i) => {
    const thickness = brace?.section.t ?? 0;
    return {
      x: xc + (i ? -side : side) * hoop.pitch / 2, y: yc,
      role: !brace ? 'post' : s.singlePost ? (i ? 'rear' : 'front') : (i ? 'outer' : 'inner'),
      plate: 0, dz: -s.postWebZ - hoop.faceB - thickness, stack: hoop.grip + thickness,
    };
  });
  return {
    ...first, side, postSection, xc, yc, hh, yTop: yc + hh, split: false, o: opposite, pileWebOffset: 0,
    postBoltPitch: 0, slotLength: 0, plateCount: 0, segments: [], mounts,
    spec: hoop.spec, specLabel: `A+B 抱箍 ${hoop.spec}`, extent: hoop.overall / 2,
  };
}

/** 立柱和钢桩共用正面螺栓。侧栓以柱翼缘中心为基准，另计桩柱间隙。 */
function postMounts(joint: BraceJoint, splice: PostSplice | undefined, top: FramePoint) {
  const post = joint.postSection;
  const { x } = top;
  const web: MemberHole[] = joint.mounts.filter(m => m.role === 'post').map(m => ({
    face: 'web', along: m.y, offset: m.x - x, radius: MOUNT_HOLE_RADIUS[12],
  }));
  const postHoles: MemberHole[] = [
    { face: 'web', along: top.y, radius: FIX.postTopSlot.width / 2, slotLength: FIX.postTopSlot.length },
    ...web,
  ];
  const pileHoles: MemberHole[] = [];
  const sideMounts = [];
  if (splice) {
    pileHoles.push(...web);
    const pile = splice.pileSection;
    const stack = splice.sideStack;
    for (const side of [-1, 1]) {
      const face = side < 0 ? 'flangeBottom' : 'flangeTop';
      const headX = x + side * pile.d / 2;
      for (const level of [-1, 1]) {
        const boltY = splice.centerY + level * joint.postBoltPitch / 2;
        const dz = -post.f / 2;
        sideMounts.push({ side, x: headX - side * stack, headX, y: boltY, dz, stack });
        postHoles.push({ face, along: boltY, radius: MOUNT_HOLE_RADIUS[12] });
        pileHoles.push({ face, along: boltY, offset: splice.pileWebOffset - dz - pile.f / 2, radius: MOUNT_HOLE_RADIUS[12] });
      }
    }
  }
  return { postHoles, pileHoles, sideMounts };
}

/** 立柱按榀内标高开孔，拉杆按同一个安装点的世界坐标放置。 */
function postTieHoles(row: PostTieRow, zs: number[], webZ: number, post: MemberSections['postF']) {
  const byFrame = zs.map((): MemberHole[] => []);
  for (const rod of row.rods) {
    const face = rod.direction > 0 ? 'flangeTop' : 'flangeBottom';
    for (const point of [rod.start, rod.end]) {
      byFrame[point.frame].push({
        face, along: point.elevation, offset: webZ - post.f / 2, radius: rod.holes[0].radius,
      });
    }
  }
  return byFrame;
}

/** 地面只分隔显示材质。柱、桩和拉杆安装孔统一从榀内标高换算到每段的下端。 */
function postLayout(s: Solution, joint: BraceJoint, splice: PostSplice | undefined, ties: PostTieRow, zs: number[]) {
  const { rear } = ties;
  const postTop = rear ? s.topR : s.topF;
  const x = rear ? s.xr : s.xf, y = rear ? s.holeR : s.holeF;
  const along = (rear ? s.beamLen - s.ovh : s.ovh) + s.hingeStationOffset;
  const screwPile = s.screwPiles?.[rear ? 1 : 0] ?? null;
  // 圆管柱由专用桩柱装配生成，不在 C 型钢腹板和翼缘上排孔。
  if (screwPile) {
    const half = screwPile.hinge.width / 2;
    const top = { x, y, along, dz: half, stack: 2 * half };
    return { top, postTop, sideMounts: [], pieces: [], splice, concretePile: null, pedestal: null, screwPile };
  }
  const beamT = s.sections.beam.t;
  const top = { x, y, along, dz: beamT, stack: joint.postSection.t + beamT };
  const { postHoles, pileHoles, sideMounts } = postMounts(joint, splice, top);
  const tieHoles = postTieHoles(ties, zs, s.postWebZ, joint.postSection);
  const ground = rear ? s.gR : s.gF;
  const bottom = rear ? s.botR : s.botF;
  const pileGrade = rear ? s.pileGradeR : ground;
  const segments = [{ pile: false, bottom: splice?.postBottom ?? bottom, top: postTop, holes: postHoles, webOffset: 0 }];
  if (splice) segments.push({ pile: true, bottom, top: splice.pileTop, holes: pileHoles, webOffset: splice.pileWebOffset });
  const pieces = segments.flatMap(segment => {
    const cut = Math.min(Math.max(ground, segment.bottom), segment.top);
    const { pile, webOffset } = segment;
    return [{ bottom: cut, end: segment.top, buried: false }, { bottom: segment.bottom, end: cut, buried: true }]
      .filter(piece => piece.end - piece.bottom > 1)
      .map(({ bottom, end, buried }) => {
        const local = (holes: MemberHole[]) => holes.filter(h => h.along >= bottom && h.along < end)
          .map(h => ({ ...h, along: h.along - bottom }));
        const base = local(segment.holes);
        const holesByFrame = tieHoles.map(holes => pile || !holes.length ? base : base.concat(local(holes)));
        return { pile, webOffset, bottom, length: end - bottom, buried, holesByFrame };
      });
  });
  const steel = splice?.pileSection ?? joint.postSection;
  const { diameterAllowance, endAllowance } = FIX.concretePile;
  const concretePile = s.concretePile ? {
    radius: (Math.max(steel.d, steel.f) + diameterAllowance) / 2,
    height: pileGrade - bottom + 2 * endAllowance,
    centerY: (bottom + pileGrade) / 2,
    centerZ: joint.pileWebOffset - steel.f / 2,
  } : null;
  const pedestal = s.pedestal && joint.postSection.type === 'C' ? pedestalLayout(joint.postSection, ground, s.pedestal) : null;
  return { top, postTop, sideMounts, pieces, splice, concretePile, pedestal, screwPile };
}

export function calculateFrameJoints(
  s: Solution, zs: number[], postTies: PostTieRow[], beamTies: BeamTies,
  beamFlangeHoles: MemberHole[], plates = braceConnectorPlates,
) {
  const { sections } = s;
  const joints = s.connections.map((connection, i) => {
    const post = i ? sections.postR : sections.postF;
    const splice = i ? s.postSplices?.rear : s.postSplices?.front;
    const opposite = s.singlePost ? s.braceMembers[1] : s.outer?.members[i] ?? null;
    const joint = s.screwPiles ? hoopJoint(s, i, opposite)
      : calculateBraceJoint(connection, s.braceMembers[i], opposite, post, plates, splice);
    return { ...joint, ...postLayout(s, joint, splice, postTies[i], zs) };
  });
  const common: MemberHole[] = [...beamFlangeHoles];
  for (const joint of joints) {
    if (joint.screwPile) {
      for (const offset of joint.screwPile.hinge.beamOffsets) {
        common.push({ face: 'flangeBottom', along: joint.top.along + offset, radius: MOUNT_HOLE_RADIUS[10] });
      }
    } else {
      common.push({ face: 'web', along: joint.top.along, radius: MOUNT_HOLE_RADIUS[16] });
    }
    for (const brace of [joint, joint.o]) {
      if (!brace) continue;
      common.push({ face: 'web', along: brace.T.along, radius: brace.holes[1].radius });
    }
  }
  const beamHoles = zs.map(() => [...common]);
  for (const { bay, start, end, height, radius, slotLength } of beamTies.rods) {
    for (const [i, point] of [start, end].entries()) {
      beamHoles[bay + i].push({ face: 'web', along: point.along, offset: height, radius, slotLength });
    }
  }
  return { joints, beamHoles };
}

export type FrameJoints = ReturnType<typeof calculateFrameJoints>;

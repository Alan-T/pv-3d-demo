import { MOUNT_HOLE_RADIUS } from '../config/engineering-rules.ts';
import type { ChannelSection, MemberHole } from './design-types.ts';
import type { ModuleMount } from './module-mounts.ts';
import type { PurlinTies } from './purlin-tie-layout.ts';
import type { EWLayout, Solution } from './solve.ts';
import type { getPurlinClipSpec } from './specs/purlin-clip-spec.ts';
import type { getPurlinConnectorSpec } from './specs/purlin-connector-spec.ts';

type ClipSpec = NonNullable<ReturnType<typeof getPurlinClipSpec>>;
type ConnectorSpec = NonNullable<ReturnType<typeof getPurlinConnectorSpec>>;
const radius = MOUNT_HOLE_RADIUS[12];

function accessoryWarnings(section: Solution['sections']['purlin'], clip: ClipSpec, connector: ConnectorSpec | null, hasSplice: boolean) {
  const warnings: string[] = [];
  if (hasSplice) {
    if (!connector) {
      warnings.push('请选择有效的檩条连接件规格，接头暂不生成连接件。');
    } else if (connector.innerDepth < section.d) {
      const overlap = (section.d - connector.innerDepth) / 2;
      warnings.push(`檩条连接件 ${connector.name} 内净高 ${connector.innerDepth} mm，小于檩条 ${section.name} 的截面高度 ${section.d} mm，上下翼缘各干涉 ${overlap} mm。请调整连接件或檩条规格。`);
    }
  }
  if (clip.height > section.d) {
    const excess = clip.height - section.d;
    warnings.push(`檩托 ${clip.name} 立边高 ${clip.height} mm，高于檩条 ${section.name} 的大边宽度 ${section.d} mm，超出 ${excess} mm。请调整檩托或檩条规格。`);
  }
  return warnings;
}

/** 檩托坐标以檩条下翼缘中点为原点，du 沿梁向上，dn 垂直梁向上，dz 从榀位向东。 */
export function calculateClipMounts(S: Solution, { ew }: EWLayout, spec: ClipSpec) {
  const { beam, purlin } = S.sections;
  const dz = S.postWebZ + beam.f / 2;
  // 檩托固定在榀上。将腹板螺栓轴线与旋转后的腹板求交，再投影到檩条长度和截面高度方向。
  const alongBeam = S.s * ew.sa, alongNormal = S.c * ew.sa;
  const cross = Math.sqrt(1 - alongBeam ** 2);
  const east = spec.webBolt * alongNormal + dz * ew.ca;
  const webDu = (alongBeam * east / cross - purlin.f / 2) / cross;
  const along = webDu * alongBeam + east;
  const webOffset = (spec.webBolt * ew.ca - dz * alongNormal) / cross - purlin.d / 2;
  const base = { du: webDu - spec.baseBolt, dn: -beam.t, stack: spec.t + beam.t };
  const web = { du: webDu + purlin.t / cross, dn: spec.webBolt, stack: spec.t + purlin.t / cross };
  const direct = ew.i === 0 ? { du: 0, dn: -beam.t, stack: purlin.t + beam.t } : null;
  return { dz, webDu, base, web, direct, along, webOffset };
}

/** 接缝中心为 dz=0。across 为檩条腹板外表面起算的翼缘孔距，腹板孔在中线上。 */
export function spliceHoleAxes(spec: ConnectorSpec) {
  const across = spec.flangeHoleOffset - spec.t;
  return [
    ...spec.flangeHoles.flatMap(dz => [
      { face: 'flangeTop' as const, dz, across },
      { face: 'flangeBottom' as const, dz, across },
    ]),
    ...spec.webHoles.map(dz => ({ face: 'web' as const, dz, across: 0 })),
  ];
}

/** 拼接螺母位于檩条内表面，翼缘夹持厚度还包括连接件和檩条之间的单侧间隙。 */
export function calculateSpliceMounts(purlin: ChannelSection, spec: ConnectorSpec) {
  // 截面干涉单独告警，预览中不能拿负间隙抵消板厚。
  const clearance = Math.max(0, (spec.innerDepth - purlin.d) / 2);
  return spliceHoleAxes(spec).map(axis => {
    const sign = axis.face === 'flangeTop' ? 1 : axis.face === 'flangeBottom' ? -1 : 0;
    return {
      ...axis,
      du: sign ? axis.across : purlin.t,
      dn: sign * (purlin.d / 2 - purlin.t),
      stack: purlin.t + spec.t + (sign ? clearance : 0),
    };
  });
}

/** 每道檩条共用同一套沿坡孔位。先汇总安装轴线，再按实际切段起点换算各段的局部孔位。 */
export function calculatePurlinJoints(
  S: Solution, layout: EWLayout, clipSpec: ClipSpec, connector: ConnectorSpec | null,
  moduleMounts: readonly ModuleMount[], ties: PurlinTies,
) {
  const { purlin } = S.sections;
  const clip = calculateClipMounts(S, layout, clipSpec);
  const splice = connector ? calculateSpliceMounts(purlin, connector) : [];
  const beamHoles: MemberHole[] = [];
  for (const t of S.purlins) {
    beamHoles.push({ face: 'flangeTop', along: t + clip.base.du, radius });
    if (clip.direct) beamHoles.push({ face: 'flangeTop', along: t + clip.direct.du, radius });
  }

  const holes: MemberHole[] = [];
  for (const z of layout.zs) {
    holes.push({ face: 'web', along: z + clip.along, offset: clip.webOffset, radius });
    if (clip.direct) holes.push({ face: 'flangeBottom', along: z + clip.along, radius });
  }
  for (const z of layout.cuts.positions) {
    for (const { face, across, dz } of splice) {
      const offset = face === 'web' ? 0 : across - purlin.f / 2;
      holes.push({ face, along: z + dz, offset, radius });
    }
  }
  for (const rod of ties.rods) {
    holes.push({ face: 'flangeBottom', along: rod.z, radius: ties.radius });
  }
  for (const mount of moduleMounts) {
    holes.push({ face: 'flangeTop', along: mount.z, radius: mount.radius });
  }

  const segments = layout.cuts.segments.map(({ start, length }) => ({
    start, length,
    holes: holes.filter(h => h.along >= start && h.along <= start + length)
      .map(h => ({ ...h, along: h.along - start })),
  }));
  const warnings = accessoryWarnings(purlin, clipSpec, connector, layout.cuts.positions.length > 0);
  return { clip, splice, beamHoles, segments, warnings };
}

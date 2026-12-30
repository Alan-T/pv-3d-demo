import { SCREW_POST_KITS } from '../../config/catalogs.ts';
import { FIX } from '../../config/engineering-rules.ts';
import { HINGE_FASTENERS_BY_POST } from './fastener-spec.ts';

type PostDiameter = keyof typeof SCREW_POST_KITS;

function resolveKits(diameter: PostDiameter) {
  const { hinge, hoop, tie } = SCREW_POST_KITS[diameter];
  const fasteners = HINGE_FASTENERS_BY_POST[diameter];
  if (!fasteners) throw new Error(`未配置 Φ${diameter} 圆管立柱的铰链螺栓`);
  const pitch = FIX.screwPile.hoopHolePitch[diameter];
  if (!pitch) throw new Error(`未配置 Φ${diameter} 圆管立柱的抱箍孔距`);
  const [length, height, width, thickness] = hinge.spec.split('*').map(Number);
  const { hingeHeight, hingePitch, hingeProfile } = FIX.screwPile;
  const [, band, hoopHeight, overall] = hoop.spec.split('*').map(Number);
  const { hoopEarGap: earGap, hoopHoleDiameter, hoopProfile } = FIX.screwPile;
  // 从管心量至两侧耳板外表面，夹持宽度包含耳板之间的净距。
  const faceA = band, faceB = earGap + band;
  // 每个圆钢杆端一套，短肢贴耳板，短肢孔居中，长肢孔从外缘向内量取。
  const [long, short, angleT, angleH] = tie.spec.slice(1).split('*').map(Number);
  return {
    hinge: {
      ...hinge, ...fasteners, ...hingeProfile, length, height, width, thickness,
      pivotDepth: hingeHeight, beamOffsets: [-hingePitch / 2, hingePitch / 2] as const,
    },
    hoop: {
      ...hoop, ...hoopProfile[diameter], pitch, height: hoopHeight, overall, thickness: band,
      earGap, faceA, faceB, grip: faceA + faceB, holeRadius: hoopHoleDiameter / 2,
      halves: { A: `A${hoop.spec}`, B: `B${hoop.spec}` },
      tieConnector: tie.spec,
      tieAngle: {
        long, short, thickness: angleT, height: angleH,
        rodOffset: long - FIX.screwPile.tieConnectorEdge, boltOffset: short / 2,
      },
    },
  };
}

const kits = new Map(Object.keys(SCREW_POST_KITS).map(key => {
  const diameter = Number(key);
  return [diameter, resolveKits(diameter as PostDiameter)];
}));

export function screwPostKit(d: number) {
  const kit = kits.get(d);
  if (!kit) throw new Error(`未配置 Φ${d} 圆管立柱的连接套件`);
  return kit;
}

export const tubeHoopSpec = (d: number) => screwPostKit(d).hoop;

import { PILE_SEAL_SPECS, SCREW_BASE_PARTS } from '../../config/catalogs.ts';
import { FIX } from '../../config/engineering-rules.ts';

const { blade, pad } = SCREW_BASE_PARTS;
const [diameter, pitch, bladeThickness] = blade.spec.slice(1).split('*').map(Number);
const [width, height, padThickness] = pad.spec.split('*').map(Number);

export const screwBaseParts = {
  blade: { ...blade, diameter, pitch, thickness: bladeThickness },
  pad: { ...pad, width, height, thickness: padThickness },
};

const seals = PILE_SEAL_SPECS.map(spec => {
  const [postDiameter, pileDiameter, thickness, height] = spec.replaceAll('Φ', '').split('*').map(Number);
  const skirtHeight = FIX.screwPile.sealSkirtHeight;
  const slope = (pileDiameter - postDiameter) / 2 / (height - skirtHeight);
  // 外锥沿法线内移一个壁厚。内锥与桩外壁交于桩顶，外锥起点略高于桩顶。
  const shoulderY = thickness * slope / (Math.hypot(1, slope) + 1);
  const bottomY = shoulderY - skirtHeight, topY = bottomY + height;
  const lipY = topY - thickness, lipRadius = pileDiameter / 2 - slope * lipY;
  return { spec, postDiameter, pileDiameter, thickness, height, shoulderY, bottomY, topY, lipY, lipRadius };
});

export type PileSeal = typeof seals[number];

export function screwBaseKit(postDiameter: number, pileDiameter: number) {
  const seal = seals.find(s => s.postDiameter === postDiameter && s.pileDiameter === pileDiameter);
  return { ...screwBaseParts, seal };
}

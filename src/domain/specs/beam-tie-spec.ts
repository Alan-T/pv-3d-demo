import { SECTOR_GASKET_SPEC } from '../../config/catalogs.ts';
import { TIE_RULES } from '../../config/engineering-rules.ts';
import { getNutStack, M10_ROD_WASHERS } from './fastener-spec.ts';

const { sectorGasket, nutCount } = TIE_RULES.beamTie;
const dimensions = SECTOR_GASKET_SPEC.split('*').map(Number);
const [width, height, thickness, radius] = dimensions;
if (dimensions.length !== 4 || !dimensions.every(v => Number.isFinite(v) && v > 0) ||
    width !== 2 * radius || height / 2 - thickness <= sectorGasket.boreRadius ||
    radius - thickness <= Math.max(sectorGasket.notchRadius, sectorGasket.boreRadius)) {
  throw new Error(`扇形垫片规格无效：${SECTOR_GASKET_SPEC}`);
}

export const BEAM_TIE_GASKET = { spec: SECTOR_GASKET_SPEC, ...sectorGasket, width, height, thickness, radius };

// 从斜梁腹板外表面沿圆钢轴线量取，模型和节点引线共用同一组安装位置。
export function getBeamTieEnd(diameter: number) {
  const { flatWasher, springWasher } = M10_ROD_WASHERS;
  return getNutStack(diameter, flatWasher.thickness, springWasher.thickness, nutCount, radius);
}

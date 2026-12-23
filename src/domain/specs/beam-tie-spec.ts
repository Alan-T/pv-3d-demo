import { TIE_RULES } from '../../config/engineering-rules.ts';
import { getNutDimensions } from './fastener-spec.ts';

const { sectorGasket, flatWasher, springWasher, nutCount } = TIE_RULES.beamTie;
const dimensions = sectorGasket.spec.split('*').map(Number);
const [width, height, thickness, radius] = dimensions;
if (dimensions.length !== 4 || !dimensions.every(v => Number.isFinite(v) && v > 0) ||
    width !== 2 * radius || height / 2 - thickness <= sectorGasket.boreRadius ||
    radius - thickness <= Math.max(sectorGasket.notchRadius, sectorGasket.boreRadius)) {
  throw new Error(`扇形垫片规格无效：${sectorGasket.spec}`);
}

export const BEAM_TIE_GASKET = { ...sectorGasket, width, height, thickness, radius };

// 从斜梁腹板外表面沿圆钢轴线量取，模型和节点引线共用同一组安装位置。
const springStart = radius + flatWasher.thickness;
const nutStart = springStart + springWasher.thickness;
export function getBeamTieEnd(diameter: number) {
  const { acrossFlats, nutHeight } = getNutDimensions(diameter);
  return {
    flatStart: radius, springStart, nutStart, acrossFlats, nutHeight, nutCount,
    end: nutStart + nutCount * nutHeight,
  };
}

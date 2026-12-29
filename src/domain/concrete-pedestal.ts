import { FIX, MOUNT_HOLE_RADIUS } from '../config/engineering-rules.ts';
import { PEDESTAL_SPECS } from '../config/catalogs.ts';
import type { ChannelSection, SharedParameters } from './design-types.ts';

function parsePedestalSpec(plate: string) {
  const { wing } = PEDESTAL_SPECS;
  const [plateWidth, plateDepth, plateThickness] = plate.split('*').map(Number);
  const [ribHeight, ribBottomWidth, ribThickness] = wing.split('*').map(Number);
  return { plateSpec: plate, plateWidth, plateDepth, plateThickness, wingSpec: wing, ribHeight, ribBottomWidth, ribThickness };
}

const singleSpec = parsePedestalSpec(PEDESTAL_SPECS.plate.single);
const dualSpec = parsePedestalSpec(PEDESTAL_SPECS.plate.dual);

/** 旧排布未保存底板或规格不在库中时，按柱型取默认板。 */
export function getPedestalSpec(singlePost: boolean, plate?: string) {
  if (plate === singleSpec.plateSpec) return singleSpec;
  if (plate === dualSpec.plateSpec) return dualSpec;
  return singlePost ? singleSpec : dualSpec;
}

/** Deal 的水泥台高度只在尚未设置时推算。修改坡度后，台座随地面移动，台高保持不变。 */
export function resolvePedestalHeight(p: SharedParameters) {
  if (p.pedestalHeight > 0) return p.pedestalHeight;
  if (p.singlePost || !p.slopeNS) return FIX.pedestal.defaultHeight;
  return Number(Math.abs(p.span * p.slopeNS * 2 / 100).toFixed(4));
}

export function initializePedestal(p: SharedParameters) {
  if (p.pileFoundationType !== 'c') return;
  p.embed = 0;
  p.pedestalHeight = resolvePedestalHeight(p);
}

/** 每个柱脚的底板与台座对中。底板孔坐标相对于板中心，分别沿榀面和东西方向。 */
export function pedestalLayout(post: ChannelSection, topY: number, base: ReturnType<typeof getPedestalSpec> & { height: number }) {
  const { widthAllowance, anchor, ribStraightHeight, ribTopWidth, ribCorner } = FIX.pedestal;
  const { plateWidth, plateDepth, ribBottomWidth } = base;
  const x = post.d / 2 + anchor.sideOffset;
  const z = post.f / 2 + anchor.sideOffset;
  const radius = MOUNT_HOLE_RADIUS[anchor.diameter];
  const holesFit = x + radius <= plateWidth / 2 && z + radius <= plateDepth / 2;
  const plateHoles = holesFit ? [-x, x].flatMap(x => [-z, z].map(y => ({ x, y, radius }))) : [];
  const wingsFit = post.d + 2 * ribBottomWidth <= plateWidth && post.f + 2 * ribBottomWidth <= plateDepth;
  return {
    ...base, topY, centerZ: -post.f / 2, width: 2 * post.d + widthAllowance, depth: base.height,
    plateHoles, wingsFit, ribStraightHeight, ribTopWidth, ribCorner,
  };
}

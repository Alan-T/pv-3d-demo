import { BRACE_CONNECTOR_SPECS } from '../../config/catalogs.ts';
import { FIX } from '../../config/engineering-rules.ts';

/** 连接板详图尺寸（mm），坐标原点取立柱孔中心线与连接板水平中线的交点。 */
export const BRACE_JOINT = {
  boltPitch: 70,     // 立柱两孔的竖向间距
  splicedPostBoltPitch: 50, // 分段时，连接板与桩柱共用的两孔间距
  boltU: 120,        // 斜撑孔至立柱孔中心线的水平距离
  rise: 30,          // 斜撑孔高出连接板水平中线的距离
  singleBack: 20,    // 单面板背边至立柱孔中心线的距离
  singleBot: 30,     // 单面板下边在斜撑侧伸过立柱孔中心线的距离
  doubleBottomHalf: 30, // 对称双面板下边的半宽
  chamferY: 5,       // 从该高度开始将板侧边斜切到下边
  slotW: 14,
  slotLength: { single: 26, double: 25 }, // 竖向长圆孔总长，按单块连接板的板型取值
} as const;

/** 按宽*高*厚解析单块连接板，原规格名称用于保存与标注。 */
export function parseBraceConnectorSpec(name: string) {
  const dimensions = name.split('*');
  if (dimensions.length !== 3 || !dimensions.every(value => /^\d+(?:\.\d+)?$/.test(value) && Number(value) > 0)) {
    throw new Error(`无效的斜撑连接板规格：${name}`);
  }
  const [width, height, thickness] = dimensions.map(Number);
  return { name, width, height, thickness };
}

export const braceConnectorPlates = {
  single: parseBraceConnectorSpec(BRACE_CONNECTOR_SPECS[0]),
  double: parseBraceConnectorSpec(BRACE_CONNECTOR_SPECS[1]),
};

/** 同一柱连接两根斜撑时，按安装处最宽的截面选板。分段取钢桩，连续柱取立柱。 */
export function needsSplitBraceConnector(paired: boolean | number, frontWidth: number, rearWidth = frontWidth) {
  return !!paired && Math.max(frontWidth, rearWidth) >= FIX.braceConnector.splitWidth;
}

/** 分装时每侧使用一块单面板。 */
export function getBraceConnectorPlate(paired: boolean | number, split: boolean, plates = braceConnectorPlates) {
  return paired && !split ? plates.double : plates.single;
}

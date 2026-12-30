import { PURLIN_CONNECTOR_SPECS } from '../../config/catalogs.ts';
import { PURLIN_CONNECTOR_HOLES } from '../../config/engineering-rules.ts';

export function getPurlinConnectorSpec(name: string) {
  if (!PURLIN_CONNECTOR_SPECS.includes(name)) return null;
  const match = /^U(\d+)\*(\d+)\*([\d.]+)\*(\d+)$/.exec(name);
  if (!match) throw new Error(`檩条连接件规格格式错误：${name}`);
  const [, depth, flange, thickness, length] = match;
  const spec = { name, d: Number(depth), f: Number(flange), t: Number(thickness), length: Number(length) };
  const { byLength, offsetByFlange, slotWidth, slotLength } = PURLIN_CONNECTOR_HOLES;
  const pattern = byLength[spec.length as keyof typeof byLength];
  if (!pattern) throw new Error(`檩条连接件 ${name} 未配置长度 ${spec.length} mm 的孔位`);
  const flangeHoleOffset = offsetByFlange[spec.f as keyof typeof offsetByFlange];
  if (flangeHoleOffset === undefined) throw new Error(`檩条连接件 ${name} 未配置翼缘宽度 ${spec.f} mm 的孔偏距`);
  return {
    ...spec,
    innerDepth: spec.d - 2 * spec.t,
    webHoles: [...pattern.webHoles],
    flangeHoles: [...pattern.flangeHoles],
    flangeHoleOffset, slotWidth, slotLength,
  };
}

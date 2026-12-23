import { Matrix4 } from 'three';
import type { MemberFace, MemberHole, Section } from '../../domain/design-types.ts';
import { EX, EY, EZ, MM } from './core.ts';
import { createPlateAssembly, plateOpening, openingsOverlap, type Opening, type createPlateWithHoles } from './plate-geometry.ts';
import { createSectionGeometry, type SectionProfile } from './section-geometry.ts';

export interface MemberGeometryParams {
  section: SectionProfile;
  length: number;
  holes?: readonly MemberHole[];
  cachedPlate?: typeof createPlateWithHoles;
  onInvalidHole?: (hole: MemberHole, reason: 'outside' | 'overlap') => void;
}

interface FacePlate {
  face?: MemberFace;
  width: number;
  center: number;
  transform: Matrix4;
}

/** 板面 y 沿杆长，x 沿截面内的板宽。横向偏移始终从整面中线起算，不能因拆板偏移半个板厚。 */
function sectionPlates(section: Section): FacePlate[] {
  const { d, f, t } = section;
  const alongX = (x: number, y: number, width: number, face?: MemberFace) => ({
    face, width, center: width / 2,
    transform: new Matrix4().makeBasis(EX, EZ, EY.clone().negate()).setPosition(x * MM, (y + t) * MM, 0),
  });
  const alongY = (x: number, face: MemberFace) => ({
    face, width: f - t, center: f / 2 - t,
    transform: new Matrix4().makeBasis(EY, EZ, EX).setPosition(x * MM, t * MM, 0),
  });
  if (section.type === 'L') return [alongX(0, 0, d, 'legX'), alongY(0, 'legY')];

  const h = d / 2, l = section.l;
  return [
    alongX(-h, 0, d, 'web'),
    alongY(-h, 'flangeBottom'), alongY(h - t, 'flangeTop'),
    alongX(-h + t, f - t, l - t), alongX(h - l, f - t, l - t),
  ];
}

function sameOpening(a: Opening, b: Opening) {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6
    && a.radius === b.radius && a.dx === b.dx && a.dy === b.dy;
}

/** 输入均为 mm。输出截面按 m 建模，杆长沿局部 z 归一化到 [0, 1]。 */
export function createMemberGeometry({ section, length, holes = [], onInvalidHole, cachedPlate }: MemberGeometryParams) {
  if (!holes.length) return createSectionGeometry(section);
  if (section.type === 'roundTube' || section.type === 'roundBar') {
    for (const hole of holes) onInvalidHole?.(hole, 'outside');
    return createSectionGeometry(section);
  }
  const plates = sectionPlates(section);
  const byPlate = new Map<FacePlate, Opening[]>();
  for (const hole of holes) {
    const plate = plates.find(item => item.face === hole.face);
    const point = plateOpening({ ...hole, x: (plate?.center ?? 0) + (hole.offset ?? 0), y: hole.along });
    const { x, y, dx, dy, radius } = point;
    if (!plate || !(radius > 0 && x > dx + radius && x < plate.width - dx - radius
      && y > dy + radius && y < length - dy - radius)) {
      onInvalidHole?.(hole, 'outside');
      continue;
    }
    // 完全重合的共用孔只开一次。部分相交仍需告警，几何层按实际轮廓合并。
    const accepted = byPlate.get(plate) ?? [];
    if (accepted.some(existing => sameOpening(existing, point))) continue;
    if (accepted.some(existing => openingsOverlap(existing, point))) onInvalidHole?.(hole, 'overlap');
    accepted.push(point);
    byPlate.set(plate, accepted);
  }
  if (!byPlate.size) return createSectionGeometry(section);
  return createPlateAssembly(plates.map(plate => ({
    outline: { width: plate.width, height: length },
    thickness: section.t,
    transform: plate.transform,
    holes: byPlate.get(plate),
  })), length, cachedPlate);
}

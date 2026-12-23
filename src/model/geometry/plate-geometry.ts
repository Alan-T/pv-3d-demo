import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MM } from './core.ts';

const CURVE_SEGMENTS = 12;
const EPS = 1e-9; // 路径坐标已换算成 m

export interface PlateHoleSpec {
  x: number;
  y: number;
  radius: number;
  slotLength?: number;
  slotAxis?: 'along' | 'across';
}

export interface PlateSegmentSpec {
  /** 板面坐标和板厚用 mm；矩形从 (0, 0) 开始，向局部 +Z 拉伸。 */
  outline: { width: number; height: number } | [number, number][];
  thickness: number;
  holes?: readonly PlateHoleSpec[];
  /** 与模型一致，变换矩阵中的平移用 m。 */
  transform?: THREE.Matrix4;
}

/** 圆孔是中心线段长度为零的长圆孔。dx、dy 为中心线段在两轴上的半长。 */
export function plateOpening({ x, y, radius, slotLength = 0, slotAxis = 'along' }: PlateHoleSpec) {
  const half = Math.max(0, slotLength / 2 - radius);
  return { x, y, radius, slotLength, slotAxis, dx: slotAxis === 'across' ? half : 0, dy: slotAxis === 'along' ? half : 0 };
}

export type Opening = ReturnType<typeof plateOpening>;

export function openingsOverlap(a: Opening, b: Opening) {
  const xGap = Math.max(0, Math.abs(a.x - b.x) - a.dx - b.dx);
  const yGap = Math.max(0, Math.abs(a.y - b.y) - a.dy - b.dy);
  return xGap ** 2 + yGap ** 2 <= (a.radius + b.radius) ** 2;
}

/** 长圆孔总长含两端半圆。along 沿板面 y，across 沿 x。 */
export function createSlotPath(
  x: number, y: number, radius: number, slotLength = 0, axis: PlateHoleSpec['slotAxis'] = 'along',
) {
  const path = new THREE.Shape();
  const cx = x * MM, cy = y * MM, r = radius * MM;
  const half = (slotLength / 2 - radius) * MM;
  if (half <= 0) {
    path.absarc(cx, cy, r, 0, 2 * Math.PI, false);
    return path;
  }
  // absarc 自动将上段终点连到本段起点，closePath 补另一条直边。
  if (axis === 'along') {
    path.absarc(cx, cy - half, r, Math.PI, 2 * Math.PI, false);
    path.absarc(cx, cy + half, r, 0, Math.PI, false);
  } else {
    path.absarc(cx - half, cy, r, Math.PI / 2, 3 * Math.PI / 2, false);
    path.absarc(cx + half, cy, r, -Math.PI / 2, Math.PI / 2, false);
  }
  path.closePath();
  return path;
}

// 圆孔与长圆孔均为凸轮廓。逐边裁剪线段 p→q，求它被另一孔覆盖的参数区间。
function coveredInterval(p: THREE.Vector2, q: THREE.Vector2, polygon: THREE.Vector2[], first: boolean) {
  let start = 0, end = 1;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const tolerance = EPS * Math.hypot(dx, dy);
    const side = (v: THREE.Vector2) => {
      const cross = dx * (v.y - a.y) - dy * (v.x - a.x);
      return Math.abs(cross) <= tolerance ? 0 : cross;
    };
    const left = side(p), right = side(q);
    if (left < 0 && right < 0) return null;
    // 同向共线边只留第一份，反向相接的直边是内部接缝，双方都去掉。
    if (!left && !right && first && dx * (q.x - p.x) + dy * (q.y - p.y) > 0) return null;
    if (left < 0) start = Math.max(start, left / (left - right));
    if (right < 0) end = Math.min(end, left / (left - right));
    if (start >= end) return null;
  }
  return { start, end };
}

/** 只处理相交的孔组。保留各孔边界未被其他孔覆盖的部分，在交点拼回闭环。 */
function unionContours(paths: THREE.Shape[]) {
  const polygons = paths.map(path => {
    const points = path.getPoints(CURVE_SEGMENTS);
    if (points[0].distanceTo(points.at(-1)!) < EPS) points.pop();
    return points;
  });
  const edges: { a: THREE.Vector2; b: THREE.Vector2; owner: number }[] = [];
  polygons.forEach((polygon, owner) => polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length];
    const covered = polygons.flatMap((other, j) => {
      const interval = owner === j ? null : coveredInterval(p, q, other, owner < j);
      return interval ? [interval] : [];
    }).sort((a, b) => a.start - b.start);
    let cursor = 0;
    const keepTo = (t: number) => {
      if ((t - cursor) * p.distanceTo(q) > EPS) edges.push({ a: p.clone().lerp(q, cursor), b: p.clone().lerp(q, t), owner });
    };
    for (const { start, end } of covered) {
      keepTo(start);
      cursor = Math.max(cursor, end);
    }
    keepTo(1);
  }));

  const contours: THREE.Vector2[][] = [];
  while (edges.length) {
    let edge = edges.pop()!;
    const loop = [edge.a];
    while (loop[0].distanceTo(edge.b) > EPS) {
      loop.push(edge.b);
      // 相切点可能同时接到两个环，优先沿原孔继续。
      const follows = (next: typeof edge) => next.a.distanceTo(edge.b) < EPS;
      let index = edges.findIndex(next => next.owner === edge.owner && follows(next));
      if (index < 0) index = edges.findIndex(follows);
      if (index < 0) return null;
      edge = edges.splice(index, 1)[0];
    }
    if (loop.length >= 3) contours.push(loop);
  }
  return contours;
}

function plateShapes(points: [number, number][], holes: readonly PlateHoleSpec[]) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * MM, y * MM)));
  const shapes = [shape], groups: Opening[][] = [];
  for (const hole of holes) {
    const point = plateOpening(hole), group = [point];
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups[i].some(other => openingsOverlap(point, other))) group.unshift(...groups.splice(i, 1)[0]);
    }
    groups.push(group);
  }
  for (const group of groups) {
    const paths = group.map(h => createSlotPath(h.x, h.y, h.radius, h.slotLength, h.slotAxis));
    const loops = group.length > 1 ? unionContours(paths) : null;
    if (!loops?.length) {
      // 单孔直接使用圆弧；极端退化的相交轮廓无法闭合时仅保留首孔。
      shape.holes.push(paths[0]);
      continue;
    }
    for (const loop of loops) {
      // 多孔围出的独立钢板仍要保留。
      if (THREE.ShapeUtils.isClockWise(loop)) shapes.push(new THREE.Shape(loop));
      else shape.holes.push(new THREE.Path(loop));
    }
  }
  return shapes;
}

// 仅在孔附近细分，避免孔边与数米外的杆端形成狭长三角面。
function rectangularStrips(width: number, height: number, holes: readonly PlateHoleSpec[]) {
  const windows = holes.map(hole => {
    const margin = hole.slotAxis === 'across' ? 2 * hole.radius : Math.max(2 * hole.radius, hole.slotLength ?? 0);
    return { hole, start: Math.max(0, hole.y - margin), end: Math.min(height, hole.y + margin) };
  }).sort((a, b) => a.start - b.start);
  const regions: { start: number; end: number; holes: PlateHoleSpec[] }[] = [];
  for (const { hole, start, end } of windows) {
    const previous = regions.at(-1);
    if (previous && previous.end >= start) {
      previous.end = Math.max(previous.end, end);
      previous.holes.push(hole);
    } else regions.push({ start, end, holes: [hole] });
  }

  const shapes: THREE.Shape[] = [], seams = new Set<number>();
  function strip(start: number, end: number, openings: PlateHoleSpec[] = []) {
    if (end <= start) return;
    shapes.push(...plateShapes([[0, start], [width, start], [width, end], [0, end]], openings));
    if (start > 0) seams.add(Math.fround(start * MM));
  }
  let cursor = 0;
  for (const region of regions) {
    strip(cursor, region.start);
    strip(region.start, region.end, region.holes);
    cursor = region.end;
  }
  strip(cursor, height);
  return { shapes, seams };
}

// 相接的窗口共享一条边，去掉这条边拉伸出的两片内部端面。
function removeInternalFaces(strips: THREE.BufferGeometry, seams: Set<number>) {
  if (!seams.size) return strips;
  const positions = strips.getAttribute('position'), keep = [];
  for (let i = 0; i < positions.count; i += 3) {
    const y = positions.getY(i);
    if (seams.has(y) && positions.getY(i + 1) === y && positions.getY(i + 2) === y) continue;
    keep.push(i, i + 1, i + 2);
  }
  strips.clearGroups();
  strips.setIndex(keep);
  const plate = strips.toNonIndexed();
  strips.dispose();
  return plate;
}

export function createPlateWithHoles({ outline, thickness, holes = [], transform }: PlateSegmentSpec) {
  const { shapes, seams } = Array.isArray(outline)
    ? { shapes: plateShapes(outline, holes), seams: new Set<number>() }
    : rectangularStrips(outline.width, outline.height, holes);
  const strips = new THREE.ExtrudeGeometry(shapes, { depth: thickness * MM, bevelEnabled: false, curveSegments: CURVE_SEGMENTS });
  const geometry = removeInternalFaces(strips, seams);
  if (transform) geometry.applyMatrix4(transform);
  return geometry;
}

/** 每块板保持独立闭合，剖切时避免把相邻板的共面接缝焊到一起。给出长度则将局部 z 归一化。 */
export function createPlateAssembly(segments: readonly PlateSegmentSpec[], length?: number, cachedPlate?: typeof createPlateWithHoles) {
  const parts = segments.map(cachedPlate ?? createPlateWithHoles);
  const geometry = BufferGeometryUtils.mergeBufferGeometries(parts);
  let start = 0;
  geometry.userData.solidRanges = parts.map(part => {
    const count = part.getAttribute('position').count;
    const range = { start, count };
    start += count;
    if (!cachedPlate) part.dispose();
    return range;
  });
  if (length !== undefined) geometry.scale(1, 1, 1 / (length * MM));
  return geometry;
}

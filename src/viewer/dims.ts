import type { RuntimeContext } from './runtime-context.ts';
import type { SceneController } from './scene.ts';
import { createDimensionGraphics, type DimensionSet } from './dimension-graphics.ts';
import { purlinTotalOffset } from './camera-framing.ts';
import { V, V3, MM, DEG, ewPlace } from '../model/geometry/core.ts';
import type { ModelParameters, NumericParameterKey } from '../domain/design-types.ts';
import { buildJointSpecs } from './joint-detail.ts';
import { PURLIN_CUT_RULES } from '../config/engineering-rules.ts';
import { createJointAnnotationRenderer } from './joint-annotations.ts';
import { placeRightAnnotations } from './roof-view.ts';
import { postCutLength } from '../domain/roof-layout.ts';
import * as THREE from 'three';

import type { Solution, EWLayout } from '../domain/solve.ts';

/* 尺寸标注：侧视、东西向、垂直组件视图的标注；文字精灵保持固定屏幕像素大小。连接节点详图见 joint-detail.ts */

/** 标记可点击编辑的蓝字标注对应参数。 */
function editable<T extends THREE.Sprite | { label: THREE.Sprite }>(d: T, k: NumericParameterKey): T {
  const sprite = d instanceof THREE.Sprite ? d : d.label;
  sprite.userData.edit = k;
  return d;
}

type FrameDimensions = { key: DimensionSet; side: DimensionSet; deep: DimensionSet; ref: DimensionSet; groundLine: DimensionSet };
type BuiltLayout = ReturnType<RuntimeContext['getBuiltState']>['layout'];

/** 两坡共用左坡的梁、撑、组件尺寸。右坡只补柱、桩及地面高差。 */
function addRoofDimensions(
  parameters: ModelParameters, left: Solution, right: Solution,
  { key, side, deep, groundLine }: FrameDimensions, at: (x: number, y: number) => THREE.Vector3,
) {
  const { mirrorX, moduleEndX, ridgeGap } = left.roof!;
  const high = left.along(left.modStarts.at(-1)! + parameters.modL).y + left.c * left.hModBot;
  key.dim(at(moduleEndX, high), at(mirrorX - moduleEndX, high), V(0, 380, 0), Math.round(ridgeGap), 'out');
  editable(key.dim(at(left.xr, 0), at(mirrorX - right.xr, 0),
    V(0, -170, 0), parameters.innerPostSpacing, 'in'), 'innerPostSpacing');

  if (left.sp) {
    // 坡度文字从右柱长度标注外侧起排，缩放时保留文字和地面线的间隔。
    const end = mirrorX - right.xf + 950;
    const endPoint = at(end, left.gy(end));
    groundLine.seg(at(left.xf, left.gF), endPoint);
    const slope = editable(groundLine.label(`南北坡度 ${Math.abs(parameters.slopeNS)}%`, endPoint, 'in', 13), 'slopeNS');
    slope.userData.outside = { at: endPoint, screenSide: 1 };
    const drop = (x: number, ground: number, offset: number) => {
      if (Math.abs(ground) < 0.005) return;
      side.dim(at(x, 0), at(x, ground), V(offset, 0, 0), Math.round(Math.abs(ground) * 100) / 100, 'out', 12);
    };
    if (!right.singlePost) {
      drop(left.xr, left.gR, -260);
      drop(mirrorX - right.xr, right.gR, -260);
    }
    drop(mirrorX - right.xf, right.gF, -260);
  }

  const columns = [
    { x: mirrorX - right.xf, top: right.topF, bottom: right.botF, splice: right.postSplices?.front,
      screw: right.screwPiles?.[0], reference: left.postSplices?.front.pileLength ?? left.lenF },
  ];
  if (!right.singlePost) columns.push({
    x: mirrorX - right.xr, top: right.topR, bottom: right.botR, splice: right.postSplices?.rear,
    screw: right.screwPiles?.[1], reference: left.postSplices?.rear.pileLength ?? left.lenR,
  });
  for (const { x, top, bottom, splice, screw, reference } of columns) {
    const offset = V(570, 0, 0);
    if (splice) {
      side.dim(at(x, splice.postBottom), at(x, top), offset, Math.round(splice.postLength), 'out');
      deep.dim(at(x, bottom), at(x, splice.pileTop), offset, postCutLength(splice.pileLength, reference), 'out');
    } else {
      const columnDims = right.pedestal ? side : deep;
      columnDims.dim(at(x, bottom), at(x, top), offset, postCutLength(top - bottom, reference), 'out');
      if (screw) deep.dim(at(x, screw.bottom), at(x, screw.top), V(260, 0, 0), screw.length, 'out');
    }
  }
}

function addFrameDimensions(
  parameters: ModelParameters,
  solution: Solution,
  layout: BuiltLayout,
  sets: FrameDimensions,
  right?: Solution,
) {
  const { key, side, deep, ref, groundLine } = sets;
  // 双坡的 3D 总览只保留外形和间距，柱高、角度和斜梁尺寸在侧视图展开。
  const profile = right ? side : key;
  const { singlePost } = solution;
  const round = Math.round;
  const annotationZ = layout.zs[layout.zs.length - 1] + 450; // 标注放在最东一榀前面（侧视图朝向相机）
  const framePoint = (x: number, y: number) => V(x, y, annotationZ);
  const slopeNormal = new V3(-solution.s, solution.c, 0);
  const offsetXY = (dx: number, dy: number) => new V3(dx * MM, dy * MM, 0);
  const offsetNormal = (k: number) => slopeNormal.clone().multiplyScalar(k * MM);
  const beamPoint = (t: number, h: number) => {
    const q = solution.along(t);
    return framePoint(q.x - solution.s * h, q.y + solution.c * h);
  };

  // ±0 水平线与倾角
  const gx0 = -900;
  const gx1 = solution.roof ? solution.roof.mirrorX + 900 : (singlePost ? solution.along(solution.beamLen).x : solution.xr) + 1100;
  ref.seg(framePoint(gx0, 0), framePoint(gx1, 0));
  ref.label('±0.000', framePoint(gx0, 60), 'ref', 13);

  const tiltRad = parameters.tilt * DEG;
  // 以斜梁中心线与 ±0 水平线的交点为圆心。单柱按 CAD 将弧脚放在柱后 400 mm。
  const x0 = solution.xf - solution.nodeF / Math.tan(tiltRad);
  const arcRadius = solution.xf - x0 + (singlePost ? 400 : 0.6 * parameters.span);
  const arcAt = (a: number) => framePoint(x0 + arcRadius * Math.cos(a), arcRadius * Math.sin(a));
  for (let i = 0; i < 48; i++) profile.seg(arcAt((tiltRad * i) / 48), arcAt((tiltRad * (i + 1)) / 48));
  for (const a of [0, tiltRad]) {
    const p = arcAt(a);
    const tick = new V3(Math.cos(a) - Math.sin(a), Math.sin(a) + Math.cos(a), 0).normalize().multiplyScalar(0.045);
    profile.seg(p.clone().sub(tick), p.clone().add(tick));
  }
  const angle = editable(profile.label(`${parameters.tilt}°`, arcAt(tiltRad * (singlePost ? 0.6 : 0.5)), 'in'), 'tilt');

  if (right && solution.roof) {
    addRoofDimensions(parameters, solution, right, sets, framePoint);
  } else if (!singlePost && parameters.slopeNS) {
    const up = parameters.slopeNS > 0;
    const slopeY = (x: number) => solution.inputSlope * (x - solution.xf);
    const rearLevel = slopeY(solution.xr);
    groundLine.seg(framePoint(gx0, slopeY(gx0)), framePoint(gx1, slopeY(gx1)));
    editable(
      groundLine.label(`${up ? '南向坡' : '北向坡'} ${Math.abs(parameters.slopeNS)}%`, framePoint(gx1 + 380, slopeY(gx1) + (up ? 40 : -40)), 'in', 13),
      'slopeNS',
    );
    // 正反坡的高差相同，水泥台旁只标实际台顶的高差，避免小坡度下两个数字重叠。
    const heightDiff = solution.pedestal ? solution.gR : rearLevel;
    const drop = (level: number) => side.dim(framePoint(solution.xr, 0), framePoint(solution.xr, level),
      offsetXY(620, 0), round(Math.abs(level) * 100) / 100, 'out');
    if (heightDiff) drop(heightDiff);
    if (!parameters.alongSlope) {
      ref.seg(framePoint(gx0, -slopeY(gx0)), framePoint(gx1, -slopeY(gx1)), true);
      const labelX = solution.pedestal || solution.screwPiles ? gx1 + 380 : solution.xr;
      ref.label(`反向参考 · ${up ? '北向坡' : '南向坡'} ${Math.abs(parameters.slopeNS)}%`, framePoint(labelX, -slopeY(labelX) + (up ? -120 : 120)), 'ref', 13);
      if (!solution.pedestal) drop(-rearLevel);
    }
  }

  // 高度与间距
  editable(key.dim(framePoint(0, 0), framePoint(0, parameters.h0), offsetXY(-230, 0), round(parameters.h0), 'in'), 'h0');
  const heightOffset = singlePost ? -230 : 230;
  const height = profile.dim(framePoint(solution.xf, 0), framePoint(solution.xf, solution.topF), offsetXY(heightOffset, 0),
    solution.screwPiles?.[0].topLevel ?? round(solution.topF), 'out');
  if (singlePost) {
    // 整排透视时柱高和角度投影很近，文字分放两侧，侧视仍贴在各自尺寸线上。
    angle.userData.outside = { at: angle.position.clone(), screenSide: 1, perspectiveOnly: true };
    height.label.userData.outside = { at: height.label.position.clone(), screenSide: -1, perspectiveOnly: true };
  }
  editable(side.dim(framePoint(solution.xf, 0), framePoint(solution.xf, parameters.braceHF), offsetXY(-heightOffset, 0), parameters.braceHF, 'in'), 'braceHF');
  if (!singlePost) {
    editable(key.dim(framePoint(solution.xf, 0), framePoint(solution.xr, 0), offsetXY(0, -170), round(parameters.span), 'in'), 'span');
    profile.dim(framePoint(solution.xr, 0), framePoint(solution.xr, solution.topR), offsetXY(solution.screwPiles ? -90 : -260, 0),
      solution.screwPiles?.[1]?.topLevel ?? round(solution.topR), 'out');
    editable(side.dim(framePoint(solution.xr, 0), framePoint(solution.xr, parameters.braceHR), offsetXY(230, 0), parameters.braceHR, 'in'), 'braceHR');
  }

  // 斜梁、斜撑连接点、悬挑
  const hTop = solution.hModBot + parameters.modT;
  const beamOffset = right ? -50 : singlePost ? hTop + 130 : -430;
  const braceOffset = right ? hTop + 145 : -210;
  profile.dim(beamPoint(0, 0), beamPoint(solution.beamLen, 0), offsetNormal(beamOffset), round(solution.beamLen), 'out');
  editable(side.dim(beamPoint(0, 0), beamPoint(solution.tF, 0), offsetNormal(braceOffset), round(solution.tF), 'in'), 'braceTopF');
  editable(side.dim(beamPoint(solution.tR, 0), beamPoint(solution.beamLen, 0), offsetNormal(braceOffset), round(solution.beamLen - solution.tR), 'in'), 'braceTopR');
  if (!singlePost) side.dim(beamPoint(solution.beamLen - solution.ovh, 0), beamPoint(solution.beamLen, 0), offsetNormal(right ? hTop + 430 : 420), round(solution.ovh), 'out');
  if (solution.outer) {
    const outerOffset = solution.screwPiles ? -175 : -320;
    editable(side.dim(beamPoint(0, 0), beamPoint(solution.outer.toF, 0), offsetNormal(outerOffset), round(solution.outer.toF), 'in'), 'braceOutF');
    editable(side.dim(beamPoint(solution.outer.toR, 0), beamPoint(solution.beamLen, 0), offsetNormal(outerOffset), round(solution.beamLen - solution.outer.toR), 'in'), 'braceOutR');
  }

  // 组件与檩条
  const moduleOffset = right ? 730 : solution.screwPiles ? 455 : 560;
  for (const m0 of solution.modStarts) editable(side.dim(beamPoint(m0, hTop), beamPoint(m0 + parameters.modL, hTop), offsetNormal(moduleOffset), parameters.modL, 'in'), 'modL');
  editable(side.dim(beamPoint(solution.purlins[0], solution.hModBot), beamPoint(solution.purlins[1], solution.hModBot), offsetNormal(right ? 465 : 330), parameters.hole, 'in'), 'hole');

  // 斜撑长度（标在斜撑外下侧）
  const braces = layout.joints.flatMap(joint => joint.o ? [joint, joint.o] : [joint]);
  for (const { E: start, end, cutLength: braceLength } of braces) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    // 选择朝下的截面法线，使尺寸线始终在斜撑外侧。
    const sideSign = dx > 0 ? -1 : 1;
    const offset = offsetXY(-dy / length * sideSign * 160, dx / length * sideSign * 160);
    side.dim(framePoint(start.x, start.y), framePoint(end.x, end.y), offset, round(braceLength), 'out');
  }

  // 同一张图纸共用一个水泥台高度，只在最外侧标一次，柱长从底板顶面起算。
  if (solution.pedestal) {
    const joint = right ? layout.joints[0] : layout.joints.at(-1)!;
    const { width, height, topY } = joint.pedestal!;
    const direction = right ? -1 : 1;
    const edge = joint.top.x + direction * width / 2;
    editable(deep.dim(framePoint(edge, topY - height), framePoint(edge, topY),
      offsetXY(direction * 135, 0), height, 'in'), 'pedestalHeight');
  } else if (solution.screwPiles) {
    // 桩长量至锥尖，埋深量至本柱地面，插入深度量至管柱下端。
    for (const pile of solution.screwPiles) {
      const { x, rear, top, bottom, ground, postBottom, length, insert } = pile;
      const outside = rear ? 1 : -1;
      editable(deep.dim(framePoint(x, bottom), framePoint(x, top), offsetXY(outside * 310, 0),
        length, 'in'), rear ? 'screwLengthR' : 'screwLengthF');
      editable(deep.dim(framePoint(x, postBottom), framePoint(x, top), offsetXY(-outside * 450, 0),
        insert, 'in'), rear ? 'screwInsertR' : 'screwInsertF');
      editable(deep.dim(framePoint(x, bottom), framePoint(x, ground), offsetXY(-outside * 190, 0),
        parameters.embed, 'in'), 'embed');
    }
  } else {
    editable(deep.dim(framePoint(solution.xf, solution.botF), framePoint(solution.xf, 0), offsetXY(230, 0), parameters.embed, 'in'), 'embed');
    if (!singlePost) editable(deep.dim(framePoint(solution.xr, solution.botR), framePoint(solution.xr, solution.embedLevelR), offsetXY(-260, 0), parameters.embed, 'in'), 'embed');
  }
  for (const [index, joint] of layout.joints.entries()) {
    const { top: { x }, postTop: top, splice } = joint;
    const outside = index ? 1 : -1, bottom = index ? solution.botR : solution.botF;
    // 人字顶内柱长度放到本坡柱跨内侧，避免压住两内柱间的可编辑尺寸。
    const inner = !!right && index === 1;
    if (splice) {
      const center = splice.centerY;
      side.dim(framePoint(x, splice.postBottom), framePoint(x, top), offsetXY(inner ? -730 : outside * 470, 0), round(splice.postLength), 'out');
      deep.dim(framePoint(x, bottom), framePoint(x, splice.pileTop), offsetXY(inner ? -730 : outside * 680, 0), round(splice.pileLength), 'out');
      side.dim(framePoint(x, center), framePoint(x, splice.pileTop), offsetXY(outside * 110, 0), round(splice.pileTop - center), 'out', 12, 0.4);
      side.dim(framePoint(x, splice.postBottom), framePoint(x, center), offsetXY(-outside * 110, 0), round(center - splice.postBottom), 'out', 12, 0.4);
    } else {
      const columnDims = joint.pedestal ? side : deep;
      columnDims.dim(framePoint(x, bottom), framePoint(x, top), offsetXY(inner ? -730 : outside < 0 ? -470 : 480, 0), round(top - bottom), 'out');
    }
  }
}

function addEastWestDimensions(parameters: ModelParameters, layout: EWLayout, ew: DimensionSet) {
  const annotationX = -500;
  const pointAt = (z: number) => V(annotationX, 0, z);
  const frameZPositions = layout.zs;

  function addBayPitch(startIndex: number, key: 'pitch' | 'pitchEnd', label: string) {
    const pitch = parameters[key];
    const projected = Math.round(pitch * layout.ew.ca);
    const note = layout.ew.i ? `（水平 ${projected}）` : '';
    const dimension = ew.dim(
      pointAt(frameZPositions[startIndex]), pointAt(frameZPositions[startIndex + 1]),
      V(-300, 0, 0), `${label} ${pitch}${note}`, 'in',
    );
    editable(dimension, key);
  }

  if (frameZPositions.length > 1) addBayPitch(0, 'pitchEnd', '首末跨榀距');
  if (frameZPositions.length > 3) {
    // 坡地的水平投影说明较长，移到阵列另一半的中间跨，避开首跨和阵列总长。
    const middleIndex = (layout.ew.i || parameters.roofType) && layout.bays.length >= 7 ? Math.floor(layout.bays.length * 0.7) : 1;
    addBayPitch(middleIndex, 'pitch', '中间跨榀距');
  }
  const arrayWidth = ew.dim(
    pointAt(-layout.arrW / 2), pointAt(layout.arrW / 2),
    V(-750, 0, 0), `组件阵列 ${Math.round(layout.arrW)}（${layout.cols} 列）`, 'in',
  );
  editable(arrayWidth, 'cols');
  if (layout.ew.i) {
    ew.label(`实际地面 ${parameters.slopeEW > 0 ? '东高西低' : '东低西高'} ${Math.abs(parameters.slopeEW)}%`, V(annotationX, -450, layout.arrW * 0.3), 'ref', 13);
  }
}

function addNormalDimensions(
  parameters: ModelParameters, solution: Solution, layout: EWLayout,
  normalDims: DimensionSet, topCuts: DimensionSet, purlinLines: DimensionSet, beamLines: DimensionSet,
) {
  const round = Math.round;
  const annotationHeight = solution.hModBot + parameters.modT + 150;
  const planePoint = (t: number, z: number) => {
    const q = solution.along(t);
    return V(q.x - solution.s * annotationHeight, q.y + solution.c * annotationHeight, z);
  };
  const offsetAlongSlope = (k: number) => new V3(solution.c, solution.s, 0).multiplyScalar(k * MM);
  const offsetEastWest = (k: number) => new V3(0, 0, k * MM);
  const halfL = layout.purlinLen / 2;
  const tLow = solution.modStarts[0];
  const tHigh = solution.modStarts[solution.modStarts.length - 1] + parameters.modL;

  const totalDistance = purlinTotalOffset(layout.purlinLen);
  const totalOffset = offsetAlongSlope(totalDistance);
  // 俯视图仅标一套切段。人字顶归到右坡外檐，避开屋脊和左坡的东西向榀距。
  const cutPoint = (z: number) => solution.roof ? V(solution.roof.mirrorX, parameters.h0, z) : planePoint(tHigh, z);
  const cutOffset = (d: number) => solution.roof ? V(d, 0, 0) : offsetAlongSlope(d);
  normalDims.dim(planePoint(tHigh, -halfL), planePoint(tHigh, halfL), totalOffset, `檩条 ×${solution.purlins.length}　${solution.sections.purlin.name}　总长 ${round(layout.purlinLen)}`, 'out', 13);
  if (layout.cuts.valid) {
    for (const seg of layout.cuts.segments) {
      const text = String(Math.round(seg.length * 10) / 10);
      normalDims.dim(planePoint(tHigh, seg.start), planePoint(tHigh, seg.start + seg.length), offsetAlongSlope(350), text, 'out', 13);
      topCuts.dim(cutPoint(seg.start), cutPoint(seg.start + seg.length), cutOffset(350), text, 'out', 13);
    }
  }
  topCuts.dim(cutPoint(-halfL), cutPoint(halfL), cutOffset(totalDistance), `檩条总长 ${round(layout.purlinLen)}（接缝${PURLIN_CUT_RULES.gap}）`, 'out', 13);

  const stops = [-halfL, ...layout.zs, halfL];
  const last = stops.length - 2;
  for (let i = 0; i <= last; i++) {
    const d = normalDims.dim(planePoint(tLow, stops[i]), planePoint(tLow, stops[i + 1]), offsetAlongSlope(-350), round(stops[i + 1] - stops[i]), i === 0 || i === last ? 'out' : 'in');
    // 各段终点依次为从西到东的榀位，最后一个终点为檩条悬挑端。
    if (i < last) normalDims.frameAxis(i + 1, d.B);
    if (i === 0) d.label.userData.outside = { at: d.A, dir: new V3(0, 0, -1) };
    else if (i === last) d.label.userData.outside = { at: d.B, dir: new V3(0, 0, 1) };
    else {
      const endBay = i === 1 || i === last - 1;
      editable(d, endBay ? 'pitchEnd' : 'pitch').label.userData.fit = { span: d.A.distanceTo(d.B), key: 'pitch' };
    }
  }
  if (last > 1) {
    const bayCount = layout.bays.length;
    const middleBayCount = bayCount - 2;
    const text =
      parameters.pitchEnd === parameters.pitch || bayCount < 2
        ? `${bayCount} × ${parameters.pitchEnd}`
        : middleBayCount > 0
          ? `${parameters.pitchEnd} + ${middleBayCount} × ${parameters.pitch} + ${parameters.pitchEnd}`
          : `${parameters.pitchEnd} + ${parameters.pitchEnd}`;
    editable(normalDims.label(text, planePoint(tLow, 0).add(offsetAlongSlope(-350)), 'in'), middleBayCount > 0 ? 'pitch' : 'pitchEnd').userData.altFor = 'pitch';
  }

  // 梁端与各道檩条中心共用西侧尺寸线，梁端的尺寸界线延伸到最西一榀。
  for (const end of [0, solution.beamLen]) {
    normalDims.seg(planePoint(end, layout.zs[0]), planePoint(end, -halfL));
  }
  const slopeStations = [0, ...solution.purlins, solution.beamLen];
  for (let i = 1; i < slopeStations.length; i++) {
    const start = slopeStations[i - 1], end = slopeStations[i];
    const endGap = i === 1 || i === slopeStations.length - 1;
    const length = endGap ? round((end - start) * 10) / 10 : round(end - start);
    normalDims.dim(planePoint(start, -halfL), planePoint(end, -halfL), offsetEastWest(-350), length, 'out', endGap ? 12 : 15);
  }
  for (const m0 of solution.modStarts) editable(normalDims.dim(planePoint(m0, halfL), planePoint(m0 + parameters.modL, halfL), offsetEastWest(350), parameters.modL, 'in'), 'modL');

  for (const t of solution.purlins) purlinLines.seg(planePoint(t, -halfL), planePoint(t, halfL));
  for (const z of layout.zs) beamLines.seg(planePoint(0, z), planePoint(solution.beamLen, z));
}

export function createDimensions(context: RuntimeContext, scene: SceneController) {
  const { parameters } = context;
  const { getScene } = scene;
  const graphics = createDimensionGraphics(context);
  const { DimSet, dimensionMaterials, disposeDimensions } = graphics;
  const renderJointAnnotations = createJointAnnotationRenderer(context, graphics);

  function build() {
    const { S: solution, layout, right } = context.getBuiltState();
    const key = new DimSet();
    const side = new DimSet();
    const deep = new DimSet();
    const ref = new DimSet();
    const groundLine = new DimSet();
    const ew = new DimSet();
    const normalDims = new DimSet();
    const topCuts = new DimSet();
    const purlinLines = new DimSet();
    const beamLines = new DimSet();

    addFrameDimensions(parameters, solution, layout, { key, side, deep, ref, groundLine }, right?.solution);
    addEastWestDimensions(parameters, layout, ew);
    addNormalDimensions(parameters, solution, layout, normalDims, topCuts, purlinLines, beamLines);

    const { specs, labelPlaneZ } = buildJointSpecs(parameters, solution, layout);
    layout.jointSpecs = specs;
    const jointG = renderJointAnnotations(specs, labelPlaneZ);
    let rightJoint: THREE.Group | undefined;
    if (right && solution.roof) {
      const mirrored = buildJointSpecs(parameters, right.solution, right.layout);
      right.layout.jointSpecs = mirrored.specs;
      rightJoint = renderJointAnnotations(mirrored.specs, mirrored.labelPlaneZ);
      placeRightAnnotations(solution.roof.mirrorX, mirrored.specs, rightJoint);
    }
    const deepG = deep.finish(dimensionMaterials.line);
    const sideG = new THREE.Group();
    sideG.add(side.finish(dimensionMaterials.line), ref.finish(dimensionMaterials.reference), deepG);
    const keyG = new THREE.Group();
    keyG.add(key.finish(dimensionMaterials.line), groundLine.finish(dimensionMaterials.ground));
    const ewG = ew.finish(dimensionMaterials.line);
    const normalG = normalDims.finish(dimensionMaterials.line);
    const topCutsG = topCuts.finish(dimensionMaterials.line);
    normalG.add(purlinLines.finish(dimensionMaterials.purlin), beamLines.finish(dimensionMaterials.beam));

    // 东西坡度：侧视标注跟着最东一榀平移，东西向、垂直组件视图的标注顺坡
    const zLast = layout.zs[layout.zs.length - 1];
    for (const gr of [keyG, sideG]) ewPlace(gr, layout.ew, zLast);
    for (const gr of [ewG, normalG, topCutsG]) ewPlace(gr, layout.ew);

    const rootG = new THREE.Group();
    rootG.add(keyG, sideG, ewG, normalG, jointG, topCutsG);
    if (rightJoint) rootG.add(rightJoint);
    getScene().root.add(rootG);
    context.state.dims = { root: rootG, key: keyG, side: sideG, deep: deepG, ew: ewG, normal: normalG, joint: jointG, rightJoint, topCuts: topCutsG };
  }

  // 标注文字保持固定的屏幕像素高度（每帧调用）
  const tmpV = new V3();
  const camDir = new V3();
  const labelRight = new V3();
  const labelParentInverse = new THREE.Matrix3();

  function updateLabels(cam: THREE.PerspectiveCamera | THREE.OrthographicCamera, viewport: Pick<HTMLElement, 'clientHeight' | 'clientWidth'> = getScene().canvas) {
    const viewportHeight = viewport.clientHeight || 1;
    const gableSide = context.state.right && context.state.view === 'side';
    const labelScale = viewport.clientWidth < 520 || gableSide ? 1 : 1.25;
    context.state.labelK = labelScale;
    const perspective = cam instanceof THREE.PerspectiveCamera;
    const viewHeight = perspective ? 2 * Math.tan(cam.fov * DEG / 2) : (cam.top - cam.bottom) / cam.zoom;
    const unitsPerPixel = viewHeight / viewportHeight;
    const collapsed = new Set<string>();
    let lastAxisZ = 0;
    cam.getWorldDirection(camDir);

    for (const sp of context.labels) {
      sp.getWorldPosition(tmpV);
      const wpp = perspective ? unitsPerPixel * Math.max(0.05, tmpV.sub(cam.position).dot(camDir)) : unitsPerPixel;
      const ud = sp.userData;
      const hgt = ud.px * labelScale * wpp;
      const w = hgt * ud.aspect;
      sp.scale.set(w, hgt, 1);
      if (ud.frameAxis) lastAxisZ = sp.position.z;

      if (ud.outside?.perspectiveOnly && !perspective) {
        sp.position.copy(ud.outside.at);
      } else if (ud.outside?.at) {
        let direction = ud.outside.dir;
        if (ud.outside.screenSide) {
          labelParentInverse.setFromMatrix4(sp.parent!.matrixWorld).invert();
          direction = labelRight.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(ud.outside.screenSide).applyMatrix3(labelParentInverse);
        }
        sp.position.copy(ud.outside.at).addScaledVector(direction, w / 2 + 6 * wpp);
      }
      if (ud.fit && w >= ud.fit.span * 0.92) collapsed.add(ud.fit.key);
    }

    const { dims, view } = context.state;
    if (dims?.root.visible && view.startsWith('joint')) {
      const joints = dims.joint.visible ? dims.joint : dims.rightJoint;
      const active = joints?.children.find(group => group.visible);
      active?.userData.updateCallouts(cam, viewport.clientWidth, viewportHeight, unitsPerPixel, view === 'joint-elev');
    }

    // 垂直组件视图已展开东西坡度，局部 Z 间距即屏幕横向间距。优先留出首末榀的位置。
    let previousAxisZ = -Infinity;
    for (const sp of context.labels) {
      const { fit, altFor, frameAxis } = sp.userData;
      if (frameAxis) {
        const z = sp.position.z;
        const gap = sp.scale.x + 3 * unitsPerPixel;
        sp.visible = z - previousAxisZ >= gap && (frameAxis === 1 || z === lastAxisZ || lastAxisZ - z >= gap);
        if (sp.visible) previousAxisZ = z;
      } else if (fit) sp.visible = !collapsed.has(fit.key);
      else if (altFor) sp.visible = collapsed.has(altFor);
    }
  }

  return { build, updateLabels, disposeDimensions };
}

export type DimensionController = ReturnType<typeof createDimensions>;

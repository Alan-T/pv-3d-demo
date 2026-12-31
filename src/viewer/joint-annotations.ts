import type { RuntimeContext } from './runtime-context.ts';
import * as THREE from 'three';
import { V, V3, MM } from '../model/geometry/core.ts';
import type { DimensionGraphics } from './dimension-graphics.ts';
import { createCalloutLines } from './joint-callouts.ts';
import { jointClippingPlanes } from './joint-clipping.ts';
import type { JointSpec, JointSpecs, JointType } from '../model/joint-view-types.ts';

export function createJointAnnotationRenderer(context: RuntimeContext, graphics: DimensionGraphics) {
  const { track } = context;
  const { dimensionMaterials, DimSet } = graphics;

  // 标注可伸出裁切盒。仅让节点标注的独立材质跳过全局剖切。
  function keepAnnotationsUnclipped(group: THREE.Group) {
    const materials = new Map<THREE.Material, THREE.Material>();
    group.traverse((object) => {
      if (!(object instanceof THREE.Line || object instanceof THREE.Sprite) || Array.isArray(object.material)) return;
      const original: THREE.Material = object.material;
      if (!materials.has(original)) {
        const material = track(original.clone());
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', '');
        };
        material.customProgramCacheKey = () => 'unclipped-joint-annotation';
        materials.set(original, material);
      }
      object.material = materials.get(original)!;
    });
  }

  function drawJoint(spec: JointSpec, defaultLabelZ: number) {
    const labels = new DimSet();
    const centerLines = new DimSet();
    const labelZ = spec.zl ?? defaultLabelZ;
    const leaders = spec.leaders.map(([x, y, , text, z = labelZ, elevationTip]) => {
      const tip = V(x, y, z);
      const sprite = labels.label(text, tip, 'out', 13);
      sprite.userData.outside = { screenSide: spec.labelSide };
      return { sprite, tip, elevationTip: elevationTip && V(...elevationTip) };
    });
    const { lines, update } = createCalloutLines(spec.clip, leaders, dimensionMaterials.line);
    track(lines.geometry);
    labels.group.add(lines);
    labels.group.userData.leaders = leaders;
    labels.group.userData.updateCallouts = update;
    const inverse = spec.matrix.clone().invert();
    const planes = jointClippingPlanes(spec.clip).map(plane => plane.applyMatrix4(inverse));
    for (const [x1, y1, x2, y2, lineZ = labelZ] of spec.lines) {
      // 中心线仅穿过本节点，在裁切盒边缘收尾，避免长虚线挤小模型。
      const a = V(x1, y1, lineZ), b = V(x2, y2, lineZ);
      let start = 0, end = 1;
      for (const plane of planes) {
        const da = plane.distanceToPoint(a), db = plane.distanceToPoint(b);
        if (da < 0 && db < 0) { end = 0; break; }
        if (da < 0) start = Math.max(start, da / (da - db));
        if (db < 0) end = Math.min(end, da / (da - db));
      }
      if (start < end) centerLines.seg(a.clone().lerp(b, start), a.clone().lerp(b, end), true);
    }

    // 拉杆局部 z=0 是安装面，尺寸界线从实际孔心和杆端起算。
    const dimZ = spec.isoDirection ? 0 : labelZ;
    for (const [x1, y1, x2, y2, ox, oy, text] of spec.dims ?? []) {
      const offset = new V3(ox * MM, oy * MM, 0);
      const { A, B, label } = labels.dim(V(x1, y1, dimZ), V(x2, y2, dimZ), offset, text, 'out', 13, 0.2);
      label.userData.outside = { at: A.clone().add(B).multiplyScalar(0.5), dir: new V3(Math.sign(ox), 0, 0) };
    }
    const group = labels.finish(dimensionMaterials.line);
    group.add(centerLines.finish(dimensionMaterials.line, dimensionMaterials.center));
    return group;
  }

  function renderJointAnnotations(specs: JointSpecs, defaultLabelZ: number) {
    const annotations = new THREE.Group();
    for (const type of Object.keys(specs) as JointType[]) {
      specs[type].forEach((spec, side) => {
        if (!spec) return;
        const group = drawJoint(spec, defaultLabelZ);
        group.userData.joint = type + side;
        group.matrixAutoUpdate = false;
        group.matrix.copy(spec.matrix);
        annotations.add(group);
      });
    }
    keepAnnotationsUnclipped(annotations);
    return annotations;
  }

  return renderJointAnnotations;
}

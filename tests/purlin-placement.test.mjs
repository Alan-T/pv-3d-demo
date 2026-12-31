import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Matrix4, Vector3 } from 'three';
import { PRESETS } from '../src/config/presets.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { braceConnectorPlates } from '../src/domain/specs/brace-connector-spec.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { MM, V } from '../src/model/geometry/core.ts';
import { createPartOptions } from '../src/model/part-options.ts';
import { createRoof } from '../src/model/roof.ts';
import { buildJointSpecs } from '../src/viewer/joint-detail.ts';
import { jointClippingPlanes } from '../src/viewer/joint-clipping.ts';
import { createMaterials } from '../src/viewer/materials.ts';
import { placeRightAnnotations } from '../src/viewer/roof-view.ts';
import { createRuntimeContext } from '../src/viewer/runtime-context.ts';
import { createView } from '../src/viewer/view.ts';

function fixture(t, changes) {
  const context = createRuntimeContext(), { state, display, track } = context;
  const root = new Group(), renderer = { shadowMap: { enabled: display.shadows } };
  const scene = { getScene: () => ({ root, renderer, canvas: { clientWidth: 1440, clientHeight: 840 }, controls: { maxZoom: 20 } }) };
  const materials = createMaterials(context, scene);
  const { M, modMats } = materials;
  t.after(() => {
    context.disposables.forEach(resource => resource.dispose());
    materials.disposeMaterials();
  });
  const p = { ...getPresetParameters(PRESETS.E), ...changes };
  const sections = resolveMemberSections(PRESETS.E.layouts[0].members);
  const partOptions = createPartOptions({
    sections, materials: M, connections: { plates: braceConnectorPlates }, geometry: { modMats }, track,
  });
  const { left, right } = createRoof(p, { sections, partOptions, solvers: { solve, layoutEW } });
  for (const side of [left, right].filter(Boolean)) {
    root.add(side.model);
    side.layout.jointSpecs = buildJointSpecs(p, side.solution, side.layout).specs;
  }
  if (right) placeRightAnnotations(left.solution.roof.mirrorX, right.layout.jointSpecs, new Group());
  left.groups.ground = new Group();
  left.groups.ground.userData.levelMatrix = new Matrix4();
  const dims = Object.fromEntries(['root', 'key', 'side', 'ew', 'normal', 'topCuts', 'joint', 'rightJoint', 'deep']
    .map(key => [key, new Group()]));
  Object.assign(state, { S: left.solution, layout: left.layout, groups: left.groups, right, dims, jointType: 'splice' });
  const view = createView(context, scene, materials);
  const show = name => {
    state.view = name;
    view.applyVisibility();
    root.updateMatrixWorld(true);
  };
  return { left, right, state, view, show, M };
}

function column(matrix, i) {
  return new Vector3().setFromMatrixColumn(matrix, i);
}

function orthogonal(matrix) {
  const [x, y, z] = [0, 1, 2].map(i => column(matrix, i).normalize());
  for (const dot of [x.dot(y), y.dot(z), x.dot(z)]) assert.ok(Math.abs(dot) < 1e-6, '安装轴线必须正交');
}

for (const [slopeEW, roofType, fix] of [[8.75, 0, 'bolt'], [-20, 1, 'clamp']]) {
  test(`图纸五东西坡度 ${slopeEW}% 的拼接正视对准实际腹板，展开、侧视和还原时孔位不漂移`, t => {
    const { left, right, state, view, show, M } = fixture(t, { slopeEW, roofType, fix });
    for (const side of [left, right].filter(Boolean)) {
      state.roofSide = side === right ? 'right' : 'left';
      const { layout, groups, solution } = side;
      for (state.jointSel of [0, 1]) {
        show('3d');
        const connectors = groups.hwSlope.children.filter(mesh => mesh.material === M.purlinConnector);
        const index = state.jointSel ? -1 : 0;
        const connector = connectors.at(index);
        const original = connector.matrixWorld.clone();
        for (const mesh of groups.slope.children.filter(m => m.isMesh)) orthogonal(mesh.matrixWorld);
        orthogonal(original);
        assert.ok(Math.abs(column(original, 2).length() - layout.purlinConnector.length * MM) < 1e-8);
        const shanks = groups.hwSlope.children.filter(m => m.geometry.userData.boltShank);
        const poses = shanks.map(m => m.instanceMatrix.array.slice());
        const axis = column(original, 1).normalize();
        const web = column(original, 0).normalize();
        const east = column(original, 2).normalize();
        const center = new Vector3(0, 0, .5).applyMatrix4(original);
        const holes = layout.purlinJoints.splice.filter(m => m.face === 'web').map(m =>
          center.clone().addScaledVector(east, m.dz * MM).addScaledVector(axis, m.du * MM));
        const webBolts = [];
        for (const shank of shanks) for (let i = 0; i < shank.count; i++) {
          const pose = new Matrix4();
          shank.getMatrixAt(i, pose);
          pose.premultiply(shank.matrixWorld);
          orthogonal(pose);
          if (column(pose, 2).dot(axis) > .99999) webBolts.push(new Vector3().setFromMatrixPosition(pose));
        }
        for (const hole of holes) assert.ok(webBolts.some(pos => pos.distanceTo(hole) < 2e-6), '腹板螺栓穿过孔心');
        const rails = groups.slope.children.filter(m => m.name === '檩条');
        const [a, b] = index === 0 ? rails.slice(0, 2) : rails.slice(-2);
        const end = new Vector3(0, 0, 1).applyMatrix4(a.matrixWorld);
        const start = new Vector3().setFromMatrixPosition(b.matrixWorld);
        assert.ok(Math.abs(start.distanceTo(end) / MM - 4) < 1e-6);
        assert.ok(center.distanceTo(end.lerp(start, .5)) < 1e-7);
        const tie = groups.purlinTies.children.find(m => m.name === '檩条拉杆');
        if (tie) {
          const rod = layout.purlinTies.rods[0];
          const mount = layout.purlinTies.mounts.at(index);
          const bolt = V(0, layout.purlinTies.offset, 0);
          bolt.z = mount.along / layout.purlinTies.length;
          const first = rails[index === 0 ? 0 : rails.length - layout.cuts.segments.length];
          const base = V(-solution.sections.purlin.d / 2, solution.sections.purlin.f / 2, 0);
          base.z = (rod.z - layout.cuts.segments[0].start) / layout.cuts.segments[0].length;
          assert.ok(bolt.applyMatrix4(tie.matrixWorld).distanceTo(base.applyMatrix4(first.matrixWorld)) < 1e-7);
        }
        show('joint-elev');
        const { dir } = view.savePose();
        assert.ok(dir.dot(axis) < -.999999);
        assert.ok(Math.abs(dir.dot(web)) < 1e-7 && Math.abs(dir.dot(east)) < 1e-7);
        const clip = layout.jointSpecs.splice[state.jointSel].clip;
        const planes = jointClippingPlanes(clip);
        assert.ok(planes[0].normal.dot(east) > .999999, '两端裁切面垂直于檩条轴线');
        for (const sign of [-1, 1]) {
          const cut = center.clone().addScaledVector(east, sign * clip.size * MM / 2);
          assert.ok(Math.abs(planes[sign === 1 ? 1 : 0].distanceToPoint(cut)) < 1e-7);
        }
        show('side');
        assert.ok(Math.abs(column(connector.matrixWorld, 2).y) < 1e-8);
        show('normal');
        assert.ok(Math.abs(column(connector.matrixWorld, 2).y) < 1e-8);
        show('3d');
        assert.ok(connector.matrixWorld.equals(original));
        shanks.forEach((mesh, i) => assert.deepEqual(mesh.instanceMatrix.array, poses[i]));
      }
    }
  });
}

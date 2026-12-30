import type { RuntimeContext, SlopeGroups } from './runtime-context.ts';
import { selectedSlope } from './roof-view.ts';
import type { SceneController } from './scene.ts';
import type { ViewerMaterials } from './materials.ts';
import { V, V3, MM, DEG, ewMatrix } from '../model/geometry/core.ts';
import * as THREE from 'three';
import { setFlatFrameDisplay } from '../model/geometry/frame-projection.ts';
import { createClippingCaps } from '../model/geometry/clipping-caps.ts';
import { createTieJointFocus } from './tie-joint-focus.ts';
import { createJointBoltThreads } from './joint-bolt-threads.ts';
import { jointClipBounds, jointClippingPlanes } from './joint-clipping.ts';
import { projectedFrame, screenAxes, jointPose, purlinTotalOffset, type CameraPose } from './camera-framing.ts';
import { isTieJoint, type JointSpec, type ViewName } from '../model/joint-view-types.ts';

type SceneCamera = THREE.OrthographicCamera | THREE.PerspectiveCamera;
type CameraFrame = { target: THREE.Vector3; orbit: THREE.Spherical; zoom: number };
type CameraTransition = {
  from: CameraFrame;
  to: CameraFrame;
  startedAt: number;
};

const LOCKED_VIEWS = new Set(['side', 'front', 'top', 'normal']);
const FOLLOW_VIEWS = new Set(['normal', 'joint-elev', 'joint-iso']);
const SIDE_FRAME_MARGIN = 400; // 侧视图从最东一榀向西保留的距离（mm）

/* 视角与显示：各视图下显示哪些部分、相机取景和切换动画 */

export function createView(context: RuntimeContext, scene: SceneController, materials: ViewerMaterials) {
  const { state, parameters, display, getBuiltState, track } = context;
  const { getScene, tryGetScene } = scene;
  const { M, ghostModules, ghostMat, applyPalette } = materials;
  let cam: SceneCamera | null = null;
  let tween: CameraTransition | null = null;
  let lastJointPose: CameraPose | null = null;

  // ---------- 显示开关与剖切 ----------

  function syncShadows(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight, root: THREE.Group) {
    if (renderer.shadowMap.enabled === display.shadows) return;
    renderer.shadowMap.enabled = display.shadows;
    sun.castShadow = display.shadows;
    renderer.shadowMap.needsUpdate = true;
    // 阴影开关影响材质着色器，切换时刷新已有构件，无需重建模型。
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Sprite || object instanceof THREE.Points)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material.needsUpdate = true;
    });
  }

  function applyDimensionVisibility(d: NonNullable<typeof state.dims>, view: ViewName) {
    d.root.visible = display.dims;
    d.key.visible = view === '3d' || view === 'side';
    d.side.visible = view === 'side';
    d.ew.visible = view === '3d' || view === 'front' || view === 'top';
    d.normal.visible = view === 'normal';
    d.topCuts.visible = view === 'top';
    const jointGroup = selectedSlope(state) && d.rightJoint ? d.rightJoint : d.joint;
    d.joint.visible = view.startsWith('joint') && jointGroup === d.joint;
    if (d.rightJoint) d.rightJoint.visible = view.startsWith('joint') && jointGroup === d.rightJoint;
    for (const joint of jointGroup.children) {
      joint.visible = joint.userData.joint === state.jointType + state.jointSel;
      if (!joint.visible) continue;
      for (const child of joint.children) {
        if (child.userData.jointView) child.visible = child.userData.jointView === view;
      }
    }
    d.deep.visible = display.buried;
  }

  function applyTransparency(view: ViewName, inJoint: boolean, mod: boolean) {
    // 檩条-组件、边压块的螺栓头在组件边框里或旁边，正视、轴测都让组件半透明
    const moduleOpacity = inJoint && !mod ? 0.2 : 0.32;
    ghostModules(view === 'normal' || (inJoint && (state.jointType === 'clip' || mod)), moduleOpacity);
    ghostMat(M.beam, inJoint && (state.jointType === 'top' || state.jointType === 'btop'), 0.42);
    // 檩条-檩条接头：连接件略透明，透出槽里的檩条接缝和螺栓
    ghostMat(M.purlinConnector, inJoint && state.jointType === 'splice', 0.6);

    const gm = M.ground;
    const wantTransparent = display.buried;
    if (gm.transparent !== wantTransparent) {
      gm.transparent = wantTransparent;
      gm.opacity = wantTransparent ? 0.5 : 1;
      gm.depthWrite = !wantTransparent;
      gm.needsUpdate = true;
    }
  }

  function applyClipping(groups: SlopeGroups, layout: NonNullable<typeof state.layout>, view: ViewName) {
    const { renderer, root } = getScene();
    const spec = view.startsWith('joint') && layout.jointSpecs?.[state.jointType][state.jointSel];
    if (!spec) {
      // 普通侧视图只保留最东一榀，使用未施加东西坡度的坐标。
      renderer.clippingPlanes = view === 'side'
        ? [new THREE.Plane(new V3(0, 0, 1), (SIDE_FRAME_MARGIN - layout.zs.at(-1)!) * MM)]
        : [];
      groups.tieFocus?.apply(null);
      return;
    }

    const planes = jointClippingPlanes(spec.clip), bounds = jointClipBounds(spec.clip);
    renderer.clippingPlanes = planes;
    if (display.bolts) {
      const threads = groups.boltThreads ??= createJointBoltThreads(groups.model, track);
      threads.apply(bounds);
    }
    const focus = groups.tieFocus ??= createTieJointFocus(groups, {
      track,
      supportMaterials: { postTie: [M.post, M.pile, M.buried], braceTie: [M.brace], beamTie: [M.beam], purlinTie: [M.purlin] },
    });
    // 切换相机不影响截面。模型重建时整个缓存随场景释放。
    const cache = groups.jointCapCache ??= new Map();
    const key = [state.jointType, state.jointSel, groups.modules.visible, display.bolts, display.buried].join(':');
    let caps = cache.get(key);
    if (!caps) {
      caps = createClippingCaps(groups.model, planes, {
        track, bounds,
        materialFor: (material, mesh) => mesh.parent === groups.modules ? M.moduleCap : focus.materialFor(material, mesh),
      });
      caps.name = 'joint-caps-' + key;
      caps.userData.noBox = true;
      root.add(caps);
      cache.set(key, caps);
    }
    caps.visible = true;
    focus.apply(isTieJoint(state.jointType) ? state.jointType : null);
  }

  function applySlopeVisibility(g: SlopeGroups, layout: NonNullable<typeof state.layout>, view: ViewName) {
    // 先还原完整的螺栓实例，再切换侧视榀位或筛选下一个节点。
    g.boltThreads?.restore();
    g.tieFocus?.restore();
    for (const caps of g.jointCapCache?.values() ?? []) caps.visible = false;

    const inJoint = view.startsWith('joint');
    const mod = ['mod', 'side', 'splice'].includes(state.jointType);
    const foundationJoint = inJoint && ['pedestal', 'screw'].includes(state.jointType);
    const frameJoint = foundationJoint || (inJoint && ['foot', 'top', 'btop'].includes(state.jointType));
    const sideView = view === 'side';

    // 整架隐藏埋地段时，柱脚详图仍保留水泥台，不改变用户的显示设置。
    g.buried.visible = foundationJoint || display.buried;
    // 查看钢架节点时，隐藏裁切盒边缘与该连接无关的檩条、檩托和组件。
    g.slope.visible = g.purlinHardware.visible = !frameJoint;
    g.modules.visible = display.modules && (!inJoint || mod || state.jointType === 'clip');
    g.postTies.visible = inJoint ? state.jointType === 'postTie' : display.postTies && !sideView;
    g.postTieHardware.visible = display.bolts;
    g.braceTies.visible = inJoint ? state.jointType === 'braceTie' : display.braceTies && !sideView;
    g.braceTieHardware.visible = display.bolts;
    g.beamTies.visible = inJoint ? state.jointType === 'beamTie' : display.beamTies && !sideView;
    g.beamTieHardware.visible = display.bolts;
    g.purlinTies.visible = inJoint ? state.jointType === 'purlinTie' : display.purlinTies && !sideView;
    g.purlinTieHardware.visible = display.bolts;
    g.hw.visible = display.bolts;

    // 侧视使用未施加东西坡度的单榀截面；通长构件与标注保持原始安装高度。
    setFlatFrameDisplay(g.model, sideView);
    for (const k of ['modules', 'slope', 'hwSlope'] as const) {
      g[k].matrix.copy(sideView ? new THREE.Matrix4() : ewMatrix(layout.ew));
      g[k].matrixWorldNeedsUpdate = true;
    }
  }

  function applyVisibility() {
    const { root, renderer, sun } = getScene();
    const { groups: g, dims: d, layout, view, right } = state;
    if (!g || !d || !layout) return;
    const inJoint = view.startsWith('joint');
    const mod = ['mod', 'side', 'splice'].includes(state.jointType);
    const sideView = view === 'side';
    const detail = FOLLOW_VIEWS.has(view) ? selectedSlope(state) : null;

    // 垂直组件展开当前坡面的东西坡度，整体视图则同时显示两坡。
    root.matrixAutoUpdate = false;
    root.matrix.copy(view === 'normal' ? ewMatrix(layout.ew).invert() : new THREE.Matrix4());
    root.matrixWorldNeedsUpdate = true;
    g.model.visible = !detail;
    applySlopeVisibility(g, layout, view);
    if (right) {
      right.groups.model.visible = !FOLLOW_VIEWS.has(view) || !!detail;
      applySlopeVisibility(right.groups, right.layout, view);
      d.normal.matrix.copy(ewMatrix(layout.ew));
      if (detail) d.normal.matrix.premultiply(detail.groups.model.matrix);
      d.normal.matrixWorldNeedsUpdate = true;
    }
    syncShadows(renderer, sun, root);
    applyDimensionVisibility(d, view);
    g.ground.visible = !inJoint;
    for (const group of [d.key, d.side]) {
      group.matrix.copy(sideView ? new THREE.Matrix4() : ewMatrix(layout.ew, layout.zs.at(-1)));
      group.matrixWorldNeedsUpdate = true;
    }
    g.ground.matrix.copy(g.ground.userData.levelMatrix);
    if (!sideView) g.ground.matrix.premultiply(ewMatrix(layout.ew));
    g.ground.matrixWorldNeedsUpdate = true;

    applyTransparency(view, inJoint, mod);
    applyPalette();
    applyClipping(detail?.groups ?? g, detail?.layout ?? layout, view);
  }

  // ---------- 相机取景与包围盒 ----------

  function normalViewPose(canvas: HTMLCanvasElement): CameraPose {
    const { S, layout } = getBuiltState();
    const n = new V3(-S.s, S.c, 0);
    const transform = selectedSlope(state)?.groups.model.matrix;
    const dir = transform ? n.clone().transformDirection(transform) : n.clone();
    const [right, up] = screenAxes(dir);
    const low = S.modStarts[0] - 500;
    const high = S.modStarts.at(-1)! + parameters.modL + purlinTotalOffset(layout.purlinLen) + 250;
    const halfW = layout.purlinLen / 2 + 350;
    const points: THREE.Vector3[] = [];
    for (const t of [low, high]) {
      for (const z of [-halfW, halfW]) {
        const q = S.along(t);
        const point = V(q.x, q.y, z).addScaledVector(n, (S.hModBot + parameters.modT) * MM);
        points.push(transform ? point.applyMatrix4(transform) : point);
      }
    }
    const { target, size } = projectedFrame(points, right, up);
    const pw = Math.max(80, canvas.clientWidth - 128);
    const ph = Math.max(80, canvas.clientHeight - 144);
    const half = (Math.max(size.x / pw, size.y / ph) * canvas.clientHeight) / 2;
    return { target, dir, zoom: 1 / half };
  }

  function jointDirection(spec: JointSpec, name: ViewName) {
    const front = name === 'joint-elev';
    if (spec.matrix) {
      const local = front ? new V3(0, 0, 1) : new V3(...spec.isoDirection);
      return local.applyMatrix3(new THREE.Matrix3().getNormalMatrix(spec.matrix)).normalize();
    }
    if (state.jointType === 'splice') {
      const { ew } = getBuiltState().layout;
      return front ? new V3(0, ew.sa, ew.ca) : new V3(-0.85, 0.65, 0.65).normalize();
    }
    if (front) return new V3(0, 0, 1);
    if (state.jointType === 'pedestal') return new V3(0.75 * spec.labelSide, 0.68, 1).normalize();
    if (state.jointType === 'mod' || state.jointType === 'side') return new V3(-0.7, 1, 1).normalize();
    // 常规轴测偏向标注侧，檩托从下坡侧看。
    const sx = state.jointType === 'clip' ? -1 : spec.labelSide;
    return new V3(0.4 * sx, 0.3, 1).normalize();
  }

  function framePose(name: ViewName): CameraPose {
    const { canvas, controls } = getScene();
    if (name === 'normal') return normalViewPose(canvas);
    const { layout, dims } = getBuiltState();
    const slope = selectedSlope(state);
    const spec = (slope?.layout ?? layout).jointSpecs?.[state.jointType][state.jointSel];
    if (!spec) throw new Error('连接节点尚未构建');
    const joint = slope ? dims?.rightJoint : dims?.joint;
    const annotations = display.dims
      ? joint?.children.find(group => group.userData.joint === state.jointType + state.jointSel)
      : undefined;
    const dir = jointDirection(spec, name);
    if (slope) dir.transformDirection(slope.groups.model.matrix);
    lastJointPose = jointPose(spec.clip, dir, canvas, annotations, controls.maxZoom);
    return lastJointPose;
  }

  function visibleBox(objs: THREE.Object3D[], pre?: THREE.Matrix4) {
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    const m = new THREE.Matrix4();
    const instance = new THREE.Matrix4();
    const visit = (o: THREE.Object3D) => {
      if (!o.visible || o instanceof THREE.Sprite || o.userData.noBox) return;
      if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const world = pre ? m.multiplyMatrices(pre, o.matrixWorld) : o.matrixWorld;
        if (o instanceof THREE.InstancedMesh) {
          // 组件实例的几何包围盒只覆盖一块板，取景和阴影应包含整个阵列。
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, instance);
            box.union(tmp.copy(o.geometry.boundingBox!).applyMatrix4(instance.premultiply(world)));
          }
        } else {
          box.union(tmp.copy(o.geometry.boundingBox!).applyMatrix4(world));
        }
      }
      for (const ch of o.children) visit(ch);
    };
    for (const o of objs) {
      o.updateWorldMatrix(true, true);
      visit(o);
    }
    return box;
  }

  function roofModels() {
    const { groups, right } = getBuiltState();
    return right ? [groups.model, right.groups.model] : [groups.model];
  }

  function placeSun(box = visibleBox(roofModels())) {
    const { sun } = getScene();
    const ctr = box.getCenter(new V3());
    const rad = box.getSize(new V3()).length() / 2 + 2;
    sun.position.copy(ctr).addScaledVector(new V3(-0.55, 0.78, 0.32).normalize(), rad + 12);
    sun.target.position.copy(ctr);
    const sc = sun.shadow.camera;
    sc.left = -rad;
    sc.right = rad;
    sc.top = rad;
    sc.bottom = -rad;
    sc.near = 0.5;
    sc.far = 2 * rad + 30;
    sc.updateProjectionMatrix();
  }

  // ---------- 视角切换与过渡动画 ----------

  function lockView(locked: boolean) {
    const { controls } = getScene();
    controls.enableRotate = !locked;
    controls.mouseButtons.LEFT = locked ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = locked ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }

  function savePose() {
    return state.layout && FOLLOW_VIEWS.has(state.view) ? framePose(state.view) : null;
  }

  function follow(oldPose: CameraPose | null) {
    const { controls } = getScene();
    if (!cam || !oldPose || !FOLLOW_VIEWS.has(state.view)) return;
    if (tween) {
      setView(state.view, true);
      return;
    }
    const np = framePose(state.view);
    const [r0, u0] = screenAxes(oldPose.dir);
    const [r1, u1] = screenAxes(np.dir);
    const off = controls.target.clone().sub(oldPose.target);
    // 垂直组件锁定了方向，跟着新的组件法向转；节点视图保留用户自己转过的方向
    const dir = state.view === 'normal' ? np.dir : cam.position.clone().sub(controls.target).normalize();
    if (state.view.startsWith('joint') && isTieJoint(state.jointType)) {
      dir.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(oldPose.dir, np.dir));
    }
    controls.target.copy(np.target).addScaledVector(r1, off.dot(r0)).addScaledVector(u1, off.dot(u0));
    cam.position.copy(controls.target).addScaledVector(dir, 60);
    cam.zoom *= np.zoom / oldPose.zoom;
    cam.updateProjectionMatrix();
    cam.lookAt(controls.target);
    controls.update();
  }

  /** 面板收放或屏幕旋转后按新画布取景，保留用户已经做过的旋转、平移和缩放。 */
  function resizeJointView() {
    if (state.view.startsWith('joint')) follow(lastJointPose);
  }

  function setView(name: ViewName, instant = false) {
    const { ortho, persp } = getScene();
    state.view = name;
    lockView(LOCKED_VIEWS.has(name));
    applyVisibility();
    if (FOLLOW_VIEWS.has(name)) {
      const p = framePose(name);
      goTo(ortho, p.target.clone().addScaledVector(p.dir, 60), p.target, p.zoom, instant);
      return;
    }
    const { dims: d } = getBuiltState();
    const objs = roofModels();
    if (name === 'side' && display.dims && d) objs.push(d.key, d.side);
    const box = visibleBox(objs);
    // 仅查看单侧节点时也可能重建模型，回到 3D 后让阴影再次覆盖两侧。
    if (state.right && name === '3d') placeSun(box);
    const ctr = box.getCenter(new V3());
    const size = box.getSize(new V3());
    const aspect = persp.aspect;
    if (name === '3d') {
      const dir = new V3(-1, 0.68, 1.25).normalize();
      const vf = persp.fov * DEG;
      const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
      const dist = (size.length() / 2 / Math.sin(Math.min(vf, hf) / 2)) * (aspect < 1 ? 0.95 : 0.86);
      goTo(persp, ctr.clone().addScaledVector(dir, dist), ctr, null, instant);
      return;
    }
    let dir: THREE.Vector3;
    let w: number;
    let h: number;
    if (name === 'side') {
      dir = new V3(0, 0, 1);
      w = size.x + (display.dims ? 1.6 : 0); // 两端文字留边
      h = size.y;
    } else if (name === 'front') {
      dir = new V3(-1, 0, 0);
      w = size.z;
      h = size.y;
    } else {
      dir = new V3(-0.002, 1, 0).normalize();
      w = size.z;
      h = size.x;
    }
    const half = Math.max(h / 2, w / 2 / aspect) * 1.1;
    goTo(ortho, ctr.clone().addScaledVector(dir, 60), ctr, 1 / half, instant);
  }

  // 在正交和透视之间切换时，先匹配旧相机的朝向和画面比例。
  function matchProjection(previous: SceneCamera, next: SceneCamera, target: THREE.Vector3, fov: number) {
    const halfFovTangent = Math.tan((fov * DEG) / 2);
    const dir = previous.position.clone().sub(target).normalize();
    if (next instanceof THREE.OrthographicCamera) {
      next.zoom = 1 / (previous.position.distanceTo(target) * halfFovTangent);
      next.position.copy(target).addScaledVector(dir, 60);
    } else {
      next.position.copy(target).addScaledVector(dir, 1 / (previous.zoom * halfFovTangent));
    }
    next.updateProjectionMatrix();
    next.lookAt(target);
  }

  function goTo(next: SceneCamera, pos: THREE.Vector3, target: THREE.Vector3, zoom: number | null, instant: boolean) {
    const { persp, controls } = getScene();
    if (!cam) return;
    // 清空上次拖动残留的旋转和平移量，保持切换起点不变，避免动画结束后继续滑动。
    if (controls.enableDamping) {
      const position = cam.position.clone();
      const focus = controls.target.clone();
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = true;
      controls.target.copy(focus);
      cam.position.copy(position);
      cam.lookAt(focus);
    }
    if (next !== cam) {
      matchProjection(cam, next, controls.target, persp.fov);
      cam = next;
      controls.object = next;
    }
    if (instant) {
      cam.position.copy(pos);
      controls.target.copy(target);
      if (zoom) {
        cam.zoom = zoom;
        cam.updateProjectionMatrix();
      }
      controls.update();
      tween = null;
      return;
    }
    // 与 OrbitControls 一样分别插值方位角、极角，避免接近俯视时方位角在最后几帧突变。
    const start = new THREE.Spherical().setFromVector3(cam.position.clone().sub(controls.target));
    const end = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
    const turn = end.theta - start.theta;
    end.theta = start.theta + Math.atan2(Math.sin(turn), Math.cos(turn));
    tween = {
      from: { target: controls.target.clone(), orbit: start, zoom: cam.zoom },
      to: { target: target.clone(), orbit: end, zoom: zoom || cam.zoom },
      startedAt: performance.now(),
    };
  }

  function stepTween(now: number) {
    const { controls } = getScene();
    if (!tween || !cam) return;
    const { from, to, startedAt } = tween;
    const progress = THREE.MathUtils.clamp((now - startedAt) / 700, 0, 1);
    const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
    controls.target.lerpVectors(from.target, to.target, eased);
    cam.position.setFromSphericalCoords(
      THREE.MathUtils.lerp(from.orbit.radius, to.orbit.radius, eased),
      THREE.MathUtils.lerp(from.orbit.phi, to.orbit.phi, eased),
      THREE.MathUtils.lerp(from.orbit.theta, to.orbit.theta, eased),
    ).add(controls.target);
    if (cam instanceof THREE.OrthographicCamera) {
      cam.zoom = from.zoom * (to.zoom / from.zoom) ** eased;
      cam.updateProjectionMatrix();
    }
    cam.lookAt(controls.target);
    if (progress >= 1) {
      tween = null;
      controls.update();
    }
  }

  function cancelTween() {
    tween = null;
  }

  function initView() {
    const { persp, controls } = getScene();
    cam = persp;
    tween = null;
    controls.addEventListener('start', cancelTween);
  }

  function disposeView() {
    tryGetScene()?.controls.removeEventListener('start', cancelTween);
    cam = null;
    lastJointPose = null;
    tween = null;
  }

  function tick(now: number) {
    const { controls } = getScene();
    if (tween) stepTween(now);
    else controls.update();
  }

  function getCamera() {
    if (!cam) throw new Error('视图相机尚未初始化');
    return cam;
  }

  return { initView, disposeView, setView, applyVisibility, placeSun, savePose, follow, tick, getCamera, resizeJointView };
}

export type ViewController = ReturnType<typeof createView>;

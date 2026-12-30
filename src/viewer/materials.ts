import type { RuntimeContext } from './runtime-context.ts';
import type { SceneController } from './scene.ts';
import * as THREE from 'three';

/* 材质、贴图、配色 */

function cellTexture(anisotropy: number) {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 488;                         // 2382 : 1134
  const g = cv.getContext('2d');
  if (!g) throw new Error('无法创建二维纹理画布');
  const fw = 9, W = cv.width - 2 * fw, H = cv.height - 2 * fw;
  g.fillStyle = '#d6dbe0'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#c3cedb'; g.fillRect(fw, fw, W, H);
  const cols = 24, rows = 6, gap = 2, mid = 6;
  const cw = (W - mid) / cols, ch = H / rows;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = fw + i * cw + (i >= cols / 2 ? mid : 0), y = fw + j * ch;
      const gr = g.createLinearGradient(x, y, x + cw, y + ch);
      gr.addColorStop(0, '#1d3157'); gr.addColorStop(1, '#16264a');
      g.fillStyle = gr;
      g.fillRect(x + gap / 2, y + gap / 2, cw - gap, ch - gap);
      g.fillStyle = 'rgba(190,205,225,0.18)';
      for (let k = 1; k <= 3; k++) g.fillRect(x + gap / 2, y + (ch * k) / 4, cw - gap, 1);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = anisotropy;
  return t;
}
function gridTexture(anisotropy: number) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  if (!g) throw new Error('无法创建二维纹理画布');
  g.fillStyle = '#d5dcc9'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(70,90,60,0.16)'; g.lineWidth = 2;
  g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/** 细小的深浅骨料纹理，前后柱、两坡及不同排布复用同一张贴图。 */
function pedestalTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ededed';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 460; i++) {
    const x = Math.random() * 256, y = Math.random() * 256, r = 0.6 + Math.random() * 2.5;
    ctx.fillStyle = i % 3 ? '#d4d4d4' : '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r * .7, y - r);
    ctx.lineTo(x + r * .4, y + r);
    ctx.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

const PALETTE = {
  drawing: {
    post: 0xb3b7bb, pile: 0x8b8f93, pilePad: 0x20988e, beam: 0xf0a020, brace: 0x96a6a5,
    postTie: 0x168eae, beamTie: 0xd45835, purlinTie: 0xa34fba, purlin: 0x3d7a50, buried: 0x858c92,
    bracket: 0x2f8fd8, clip: 0x38b26a, clamp: 0x8a63d2, purlinConnector: 0xff287d,
    hoopA: 0x2679cb, hoopB: 0xe68927, postTieConnector: 0x0f9985,
  },
  steel: {
    post: 0xb8bfc5, pile: 0x90979d, pilePad: 0x586b79, beam: 0xb8bfc5, brace: 0xb1b8be,
    postTie: 0xb8bfc5, beamTie: 0xb8bfc5, purlinTie: 0xb8bfc5, purlin: 0xa9b1b8, buried: 0x7d858c,
    bracket: 0x98a1a9, clip: 0xa3abb3, clamp: 0xc4cad0, purlinConnector: 0xa9b1b8,
    hoopA: 0x98a1a9, hoopB: 0x98a1a9, postTieConnector: 0x98a1a9,
  },
};

const steel = () => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.18 });
export function createMaterials(context: RuntimeContext, scene: SceneController) {
  const M = {
    moduleCap: new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.35, metalness: 0.4, side: THREE.DoubleSide }),
    post: steel(), pile: steel(), pilePad: steel(), beam: steel(), brace: steel(), postTie: steel(), beamTie: steel(), purlinTie: steel(), purlin: steel(), buried: steel(), bracket: steel(), clip: steel(),
    hoopA: steel(), hoopB: steel(), postTieConnector: steel(),
    clamp: new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.45 }),   // 铝压块
    ground: new THREE.MeshLambertMaterial(),
    concrete: new THREE.MeshStandardMaterial({ color: 0x9b9994, roughness: 0.95, transparent: true, opacity: 0.58, depthWrite: false }),
    pedestal: new THREE.MeshStandardMaterial({ color: 0x95999d, roughness: 1 }),
    // 紧固件统一金属灰色系，以色阶区分零件；六角头/螺母使用平面着色突出棱面。
    boltSteel: new THREE.MeshStandardMaterial({ color: 0xb4b4b4, roughness: 0.42, metalness: 0.5, flatShading: true }),
    boltNut: new THREE.MeshStandardMaterial({ color: 0x929292, roughness: 0.42, metalness: 0.5, flatShading: true }),
    boltWasher: new THREE.MeshStandardMaterial({ color: 0xd4d4d4, roughness: 0.48, metalness: 0.5 }),
    boltSpring: new THREE.MeshStandardMaterial({ color: 0x727272, roughness: 0.45, metalness: 0.5 }),
    purlinConnector: new THREE.MeshStandardMaterial({ color: 0xff287d, roughness: 0.5, metalness: 0.12 }),
  };
  function applyPalette() {
    const pal = context.display.drawingColors ? PALETTE.drawing : PALETTE.steel;
    for (const k of Object.keys(pal) as (keyof typeof pal)[]) M[k].color.setHex(pal[k]);
  }

  // 光伏组件：边框、背板、正面电池片（BoxGeometry 六个面的材质顺序 +x −x +y −y +z −z）
  const modFrame = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.35, metalness: 0.4 });
  const modBack = new THREE.MeshStandardMaterial({ color: 0xe9ebed, roughness: 0.8 });
  const modTop = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.15 });
  const modMats = [modFrame, modFrame, modTop, modBack, modFrame, modFrame];

  // 半透明：垂直组件视图里透出组件下面的檩条和斜梁；节点视图里透出被斜梁、组件挡住的部分（相当于 CAD 的虚线）
  function ghostMat(m: THREE.Material, on: boolean, opacity: number) {
    if (!!m.userData.ghost === on) return;
    m.userData.ghost = on;
    m.transparent = on;
    m.opacity = on ? opacity : 1;
    m.depthWrite = !on;
    m.needsUpdate = true;
  }
  function ghostModules(on: boolean, opacity?: number) {
    for (const m of [modFrame, modTop, modBack, M.moduleCap]) {
      ghostMat(m, on, opacity || 0.32);
      if (on) m.opacity = opacity || 0.32;
    }
  }

  function initMaterials() {
    const anisotropy = scene.getScene().renderer.capabilities.getMaxAnisotropy();
    M.ground.map = gridTexture(anisotropy);
    M.pedestal.map = pedestalTexture();
    modTop.map = cellTexture(anisotropy);
    M.ground.needsUpdate = true;
    modTop.needsUpdate = true;
  }

  function disposeMaterials() {
    for (const material of new Set([...Object.values(M), ...modMats])) {
      material.map?.dispose();
      material.map = null;
      material.dispose();
    }
  }

  return { M, modMats, applyPalette, ghostMat, ghostModules, initMaterials, disposeMaterials };
}

export type ViewerMaterials = ReturnType<typeof createMaterials>;

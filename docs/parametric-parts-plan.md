# 通用参数化构件与连接件改造设计方案

> 本文档基于当前 `src/` 代码结构梳理，针对**主构件（立柱、斜梁、斜撑、檩条）截面与开孔通用化**、**紧固件（螺栓/垫片/螺母）去业务解耦**、**连接件参数化装配**给出完整的架构设计与分步落地路径。

---

## 当前实现

- [排布计算](../src/domain/member-layout.ts) 汇总桩柱、斜撑、斜梁、檩条、组件和拉杆的安装数据。开孔、紧固件和节点标注读取同一组孔位与夹持厚度。
- 型材统一通过 [createMemberGeometry](../src/model/geometry/drilled-section-geometry.ts) 开圆孔或长圆孔。剖切封口直接使用 [clipping-caps.ts](../src/model/geometry/clipping-caps.ts)。下文列出的三个旧开孔函数已删除。
- 压块、扇形垫片和斜撑连接板共用 [PlatePart](../src/model/parts/plate-part.ts)。各零件描述板片轮廓、孔位和局部变换，统一生成实体、缓存和装配。
- [构件缓存](../src/model/parts/structural-member.ts) 按截面、长度、孔位和朝向复用几何，重建后释放未使用的资源。组件采用实例化绘制，取景范围覆盖全部实例。

### 大排布性能对比

在项目根目录运行 `node --import tsx scripts/benchmark-bracket.mjs` 可测量当前版本。用图纸二的 3 排 × 60 列、22 榀，启用桩柱分段和三类全跨拉杆，交替切换两档倾角。每种固定方式预热 4 次，记录随后 12 次求解、装配和世界矩阵更新的耗时中位数。

| 固定方式 | 本轮改动前 | 改动后 | 主场景预计绘制批次 | 螺栓数（前后一致） |
| --- | ---: | ---: | ---: | ---: |
| 压块 | 43.58 ms | 31.13 ms | 2202 → 1128 | 2128 |
| 螺栓 | 43.16 ms | 29.33 ms | 2192 → 1118 | 2482 |

表中为同一台机器的本地测量。批次按全部入镜时的网格和材质分组估算，排除阴影、标注及剖切封口。脚本不启动 WebGL，未测量浏览器帧率。

---

## 一、 改造前的情况与核心问题

当前代码已完成领域计算与 3D 建模目录分层（`domain/`、`config/`、`model/`、`viewer/`、`app/`），并在底层具备一定通用能力，但在**参数化复用**上仍有四处关键耦合：

### 1. 主构件截面类型与开孔能力割裂
- **类型强绑定**：[design-types.ts](file:///d:/github/pv-3d-demo/src/domain/design-types.ts#L16-L22) 中的 `MemberSections` 将 `postF`、`postR`、`pileF`、`pileR`、`beam`、`purlin`、`braceF`、`braceR`、`braceOF`、`braceOR` 全部限制为 `ChannelSection`；[PostPart](file:///d:/github/pv-3d-demo/src/model/parts/post.ts)、[BracePart](file:///d:/github/pv-3d-demo/src/model/parts/brace.ts) 构造函数参数也直接写了 `ChannelSection`。
- **开孔入口碎片化**：[drilled-section-geometry.ts](file:///d:/github/pv-3d-demo/src/model/geometry/drilled-section-geometry.ts) 针对不同部位写了三个独立函数：
  - `createDrilledAngleGeometry`（仅角钢一肢开圆孔）
  - `createDrilledPurlinGeometry`（仅 C 型钢下翼缘开圆孔）
  - `createDrilledChannelWebGeometry`（仅 C 型钢腹板开圆孔或长圆孔）
  - 立柱（柱顶长圆孔、柱脚连接孔、钢桩拼接孔）、斜撑（两端连接孔）、斜梁（柱顶/斜撑孔）尚未接入统一的开孔建模。
- **长圆孔绘制重复**：`drilled-section-geometry.ts`（`absellipse`）、[purlin-connector-geometry.ts](file:///d:/github/pv-3d-demo/src/model/geometry/purlin-connector-geometry.ts)（`absarc` + 直线）与 [bolts.ts](file:///d:/github/pv-3d-demo/src/model/parts/bolts.ts)（`createSlotShape`）各自维护了一套长圆孔轮廓生成逻辑。

### 2. 紧固件（螺栓组）与支架业务强耦合
- [BoltsPart](file:///d:/github/pv-3d-demo/src/model/parts/bolts.ts#L65-L105) 构造函数强依赖 `beamSection`、`purlinSection`、`CLIP`；内部 `connectionBolt` 按 [fastener-spec.ts](file:///d:/github/pv-3d-demo/src/domain/specs/fastener-spec.ts) 的 `JOINT_FASTENER_RULES[kind].includeBeamWeb` 自动叠加 `beamSection.t`。
- 外部无法通过“螺栓规格 + 长度 + 实际夹紧厚度 + 垫片/螺母/长圆孔组合”直接参数化调用。
- [BeamTiePart](file:///d:/github/pv-3d-demo/src/model/parts/beam-tie.ts) 中的端头大平垫、弹垫、双螺母单独用 `addMember` 循环放置，未复用紧固件几何组装逻辑。

### 3. 连接件各自维护几何与螺栓点位
- [PurlinClipPart](file:///d:/github/pv-3d-demo/src/model/parts/purlin-clip.ts)（L 形檩托）、[PurlinConnectorPart](file:///d:/github/pv-3d-demo/src/model/parts/purlin-connector.ts)（U 形拼接件）、[BraceConnectorPart](file:///d:/github/pv-3d-demo/src/model/parts/brace-connector.ts)（单/双面斜撑连接板）和 [ClampPart](file:///d:/github/pv-3d-demo/src/model/parts/clamp.ts) 各自维护一套轮廓拉伸与螺栓坐标计算，缺乏统一的“板件分段 + 孔位 + 螺栓安装点”声明接口。

### 4. 构件构建器存在模板代码重复
- `PostPart`、`BeamPart`、`BracePart`、[PurlinPart](file:///d:/github/pv-3d-demo/src/model/parts/purlin.ts)、[PostTiePart](file:///d:/github/pv-3d-demo/src/model/parts/post-tie.ts)、[PurlinTiePart](file:///d:/github/pv-3d-demo/src/model/parts/purlin-tie.ts) 都在重复“生成无孔几何 → 按孔位签名缓存有孔几何 → 调用 `addMember` 放置 → `track` 资源跟踪”。

---

## 二、 目标架构设计（三层解耦）

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 业务装配层 (src/model/bracket.ts & domain-specific Parts)               │
│ 职责：计算构件起终点、长度、方向向量、孔位坐标、连接叠厚、统计口径      │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ 参数化调用
┌───────────────────────────────▼─────────────────────────────────────────┐
│ 通用构件与连接件层 (Generic Member & Connector Builders)                │
│  - StructuralMemberPart：统一管理截面几何、开孔缓存、addMember 与封口    │
│  - PlateConnectorPart  ：按板段列表组装连接件几何并输出世界坐标螺栓点位  │
└───────────────┬───────────────────────────────┬─────────────────────────┘
                │                               │
┌───────────────▼───────────────┐ ┌─────────────▼─────────────────────────┐
│ 通用截面与开孔原语层           │ │ 通用紧固件批处理层                     │
│ createMemberGeometry          │ │ FastenerBatcher                       │
│ createPlateWithHoles          │ │ createFastenerParts                   │
│ createSlotPath                │ │ (螺栓 + 螺母 + 平/弹/锯齿垫 + 长圆孔)  │
└───────────────────────────────┘ └───────────────────────────────────────┘
```

---

## 三、 核心模块详细设计

### 模块 1：通用型材与开孔几何原语

#### 1.1 统一截面类型与开孔描述（`src/domain/design-types.ts` / `src/model/geometry/`）

扩展现有 [section-geometry.ts](file:///d:/github/pv-3d-demo/src/model/geometry/section-geometry.ts) 的截面定义，并定义与具体业务构件无关的开孔输入契约：

```ts
export type SectionProfile =
  | { type: 'C'; d: number; f: number; l: number; t: number }
  | { type: 'L'; d: number; f: number; t: number }
  | { type: 'roundTube'; d: number; t: number }
  | { type: 'rectTube'; d: number; f: number; t: number } // 预留方/矩管
  | { type: 'H'; d: number; f: number; tw: number; tf: number }; // 预留 H 型钢

/** 截面内可开孔的平板面标识（局部坐标定义见下表） */
export type MemberFace =
  | 'web'          // 腹板（C 型钢 / H 型钢）
  | 'flangeTop'    // 上翼缘（C 型钢 x = +d/2 侧，或 H 型钢上翼缘）
  | 'flangeBottom' // 下翼缘（C 型钢 x = -d/2 侧，或 H 型钢下翼缘）
  | 'legX'         // 角钢沿 x 肢（y ∈ [0, t]）
  | 'legY';        // 角钢沿 y 肢（x ∈ [0, t]）

export interface MemberHole {
  face: MemberFace;
  along: number;       // 沿杆件长度方向的中心坐标 (mm)，范围 [0, length]
  offset?: number;     // 截面面内横向偏移 (mm)，默认居中（如腹板中心 offset = 0）
  radius: number;      // 孔半径（圆孔半径或长圆孔半宽）(mm)
  slotLength?: number; // 长圆孔总长 (mm)；缺省或 <= 2*radius 时为圆孔
  slotAxis?: 'along' | 'across'; // 长圆孔主轴方向：沿杆长或沿截面宽，默认 'along'
}

export interface MemberGeometryParams {
  section: SectionProfile;
  length: number;       // 实际构件长度 (mm)
  holes?: MemberHole[]; // 开孔清单；为空时退化为无孔截面拉伸
}
```

#### 1.2 统一实现机制：按面拆分 + 局部窗口细分 + 单位长度归一化

1. **平板拆解映射表**：将任意开口薄壁截面拆分为若干子板（带拉伸方向矩阵和默认面内中线坐标）：
   - **`C` 型钢**（腹板外表面在 $y=0$、高沿 $x \in [-d/2, d/2]$）：
     - `web`：板宽 $[-d/2, d/2]$，厚 $t$，含两端与翼缘衔接规则
     - `flangeBottom`：位置 $x=-d/2$，板宽 $[t, f]$，厚 $t$ + 下卷边（无孔部分直接拉伸）
     - `flangeTop`：位置 $x=d/2-t$，板宽 $[t, f]$，厚 $t$ + 上卷边
   - **`L` 型钢**：
     - `legX`：位置 $y=0$，板宽 $[0, d]$，厚 $t$
     - `legY`：位置 $x=0$，板宽 $[t, f]$，厚 $t$
2. **按需钻孔**：
   - 遍历各子板：若 `holes` 中存在属于该 `face` 的孔，调用统一的 `drilledPlate` 生成带局部细分窗口的板件；否则直接 `ExtrudeGeometry` 整段拉伸。
   - **保留关键不变量**：合并子板时必须保留 `geometry.userData.solidRanges` 与 `unitLength`（沿局部 $z$ 缩放到 $[0, 1]$），确保：
     1. 兼容 [core.ts](file:///d:/github/pv-3d-demo/src/model/geometry/core.ts#L15-L22) 的 `addMember` 矩阵放置；
     2. 兼容 [clipping-caps.ts](../src/model/geometry/clipping-caps.ts) 的剖切封口算法（避免共面子板内缝被误焊为单轮廓）。
3. **封闭截面（圆管 / 方矩管）处理策略**：
   - 无孔时直接走 `createSectionGeometry`（已有 `roundTubeShape`）。
   - 若未来圆管/方管需要开孔：方矩管四面仍为平板，可直接复用四面拆板 + `drilledPlate`；圆管曲面不宜走 `drilledPlate`，建议采用“贯穿圆孔标记贴片”或“端头连接耳板（由连接件承担开孔）”。
4. **统一 `createSlotPath` 工具**：
   - 将长圆孔路径生成统一抽为 `createSlotPath(cx, cy, radius, slotLength, axis)`（用两段直线 + 两个半圆 `absarc` 精确构造，替代 `absellipse` 近似，同时供钻孔板、连接件和长圆孔垫片/指示面复用）。

---

### 模块 2：通用参数化紧固件批处理器（`FastenerBatcher`）

将当前 [bolts.ts](file:///d:/github/pv-3d-demo/src/model/parts/bolts.ts) 拆分为**无业务依赖的底层紧固件引擎**和**支架业务适配层**。

#### 2.1 纯参数化紧固件接口

```ts
export interface FastenerAssemblySpec {
  diameter: 8 | 10 | 12 | 16; // 对应 NUT_DIMENSIONS / BOLT_DIMENSIONS
  length: number;             // 公称长度 (mm)
  stack: number;              // 实际夹紧总厚度 (mm)，局部 z ∈ [-stack, 0]
  headType?: 'hex' | 'socket';
  headWasher?: 'none' | 'flat' | 'serrated';
  nutWasher?: boolean | { radius: number; thickness: number };
  spring?: boolean;
  nutCount?: 1 | 2;           // 默认 1；双螺母用于圆钢拉杆等
  slot?: {
    length: number;
    width: number;
    /** 长圆孔指示面相对螺母侧外表面 (z=0) 的偏移列表 (mm) */
    offsets: number[];
  };
}

export interface FastenerPose {
  /** 螺母侧被连接件外表面中心（世界/分组坐标，单位 m） */
  position: THREE.Vector3;
  /** 螺栓轴线单位方向（由螺杆头部指向螺母侧） */
  axis: THREE.Vector3;
  /** 局部 y 轴方向（决定六角头对边朝向与长圆孔长轴方向） */
  up: THREE.Vector3;
}
```

#### 2.2 `FastenerBatcher` 核心职责
1. **无业务假设**：构造函数只接收材质表（`steel`、`nut`、`washer`、`spring`、`slot`）和资源跟踪器 `track`，不再接收 `beamSection`、`purlinSection`、`CLIP`。
2. **几何自动构建与去重缓存**：`add(spec, pose)` 按 `spec` 序列化键缓存 `[BufferGeometry, Material][]`，内部复用现有的 [bolt-geometry.ts](file:///d:/github/pv-3d-demo/src/model/geometry/bolt-geometry.ts)、`nut-geometry.ts`、`washer-geometry.ts`、`serrated-washer-geometry.ts`。
3. **分组输出**：支持 `add(spec, pose, groupKey)`，在 `flush(targetGroups)` 时按 `groupKey` 分别调用 `instanced()` 生成 `InstancedMesh`，并返回按规格汇总的用量统计。
4. **业务适配层保留兼容**：
   - 原 `BoltsPart` 保留为支架专用适配层（可内部持有 `FastenerBatcher`），负责将 `'top'`、`'foot'`、`'splice'`、`'clampMid'` 等业务枚举与 `beamSection.t` / `purlinSection.t` / `CLIP.t` 换算为具体的 `FastenerAssemblySpec`，保证 [report.ts](file:///d:/github/pv-3d-demo/src/domain/report.ts) 工程量统计口径（`m16`、`m12`、`spliceBolts`、`purlinTieBolts`、`m8`、`m8c`）零变化。
   - [BeamTiePart](file:///d:/github/pv-3d-demo/src/model/parts/beam-tie.ts) 中的平垫、弹垫、双螺母端头组装可逐步统一调用 `FastenerBatcher`（扇形垫片作为自定义附件保留）。

---

### 模块 3：通用连接件原语（板件组装 + 螺栓安装点）

针对钣金/折弯板/连接板类零件，抽象通用的**“板段几何 + 局部螺栓点”**描述模型：

```ts
export interface PlateHoleSpec {
  x: number;          // 板面局部 x (mm)
  y: number;          // 板面局部 y (mm)
  radius: number;     // 孔半径 (mm)
  slotLength?: number;// 可选长圆孔总长 (mm)
  slotAngle?: number; // 可选长圆孔旋转角 (rad)
}

export interface PlateSegmentSpec {
  /** 规则矩形板传 width/height；异形板（如斜撑连接板）传自定义轮廓点 */
  outline: { width: number; height: number } | [number, number][];
  thickness: number;
  holes?: PlateHoleSpec[];
  /** 该板段相对连接件局部原点的位置与朝向矩阵（mm 尺度描述后转 m） */
  transform: THREE.Matrix4;
}

export interface BoltMountPoint {
  /** 连接件局部坐标下的基准点（m） */
  position: THREE.Vector3;
  /** 连接件局部坐标下的螺栓轴向与长圆孔方向 */
  axis: THREE.Vector3;
  up: THREE.Vector3;
  /** 该连接件自身的板厚贡献（mm），加上被连接件厚度即为最终 stack */
  ownThickness: number;
  fastener: Omit<FastenerAssemblySpec, 'stack'>;
}

export interface GenericConnectorBuildResult {
  geometry: THREE.BufferGeometry; // 合并多板段后的完整连接件几何体
  mounts: BoltMountPoint[];
}
```

#### 对现有连接件的统一覆盖
| 现有连接件 | 通用化映射方式 | 收益 |
| :--- | :--- | :--- |
| **L 形檩托**（`PurlinClipPart`） | 2 个 `PlateSegmentSpec`（底板 + 立板）+ 2 个 `BoltMountPoint`（底边螺栓 + 立边螺栓） | 檩托本身带真实安装孔位，不再只是无孔 L 形挤压体 |
| **U 形拼接件**（`PurlinConnectorPart`） | 3 个 `PlateSegmentSpec`（腹板 + 上下翼缘，复用 `createPlateWithHoles`）+ 翼缘/腹板 `BoltMountPoint[]` | 废弃 `purlin-connector-geometry.ts` 中重复的矩形+长圆孔代码 |
| **斜撑连接板**（`BraceConnectorPart`） | 单/双面多边形 `outline` 传入 `PlateSegmentSpec` + 柱侧/撑侧 `BoltMountPoint[]` | 连接板几何上带真实开孔，孔位坐标、连接板几何与螺栓共源 |
| **组件压块**（`ClampPart`） | 复杂铝型材截面保留 `clamp-geometry.ts`，螺栓点位可统一收口到 `BoltMountPoint` | 统一紧固件调用方式 |

---

### 模块 4：通用大件构件构建器（`StructuralMemberPart`）

新增 `src/model/parts/structural-member.ts` 作为所有大件的统一建模器：

```ts
export interface StructuralMemberSpec {
  name?: string;
  section: SectionProfile;
  material: THREE.Material;
  capMaterial?: THREE.Material;
}

export interface MemberPlacement {
  origin: THREE.Vector3;  // 构件起点（世界/分组坐标，m）
  xAxis: THREE.Vector3;   // 截面局部 x 方向（单位向量）
  yAxis: THREE.Vector3;   // 截面局部 y 方向（单位向量）
  axis: THREE.Vector3;    // 构件纵向单位向量（长度方向）
  length: number;         // 构件长度 (mm)
  holes?: MemberHole[];   // 本根构件上的开孔清单
  userData?: Record<string, unknown>;
}
```

- **内部机制**：
  1. 对同一 `StructuralMemberSpec`，持有一份无孔单位长度几何体 `baseGeometry`（`createSectionGeometry`）和截面封口 `capGeometry`。
  2. `place(parent, placement)` 时：
     - 若 `placement.holes?.length` 为空，直接复用 `baseGeometry`；
     - 若有开孔，按 `{ length, holes }` 生成缓存键，命中则复用，未命中则调用 `createMemberGeometry` 创建并 `track`。
     - 统一调用 `addMember(parent, geometry, material, origin, xAxis, yAxis, axis * length * MM)`。
- **各业务构件瘦身**：
  - `PostPart`：只负责计算地上/地下段起止高度、钢桩拼接偏移与水泥灌注桩；立柱与钢桩主体全部委托给 `StructuralMemberPart`，同时传入柱顶长圆孔、柱脚孔、拼接孔。
  - `BeamPart`：只负责根据 `layout.beamTies`、`S.xf/S.xr` 计算孔位，委托 `StructuralMemberPart` 放置。
  - `BracePart`：只负责计算上下端坐标与局部坐标系，委托 `StructuralMemberPart` 放置（并支持在上下端传入长圆孔/圆孔）。
  - `PurlinPart`：每段切割檩条直接构建 `MemberPlacement`（附带檩条拉杆孔与端头连接孔）委托放置。

---

## 四、 与现有系统的兼容约束

1. **单位长度与矩阵放置约定**：`createMemberGeometry` 必须保持局部 $z \in [0, 1]$（即 `unitLength` 归一化），或明确由 `StructuralMemberPart` 统一处理缩放，不可破坏 [core.ts](file:///d:/github/pv-3d-demo/src/model/geometry/core.ts) `addMember` 与 [bracket.ts](file:///d:/github/pv-3d-demo/src/model/bracket.ts#L41-L72) `liftFrames` 的 `Matrix4` 假设。
2. **剖切封口完整性**：有孔型材由多个子板拼接而成，必须继续写入 `geometry.userData.solidRanges`，避免 [clipping-caps.ts](../src/model/geometry/clipping-caps.ts) 切开型材时将共面子板内缝错误闭合。
3. **东西坡度变换**：沿用当前分组约定——随榀平移动的杆件（立柱、斜梁、斜撑）放入 `model` 参与 `liftFrames`；顺坡连续杆件（檩条、组件）放入 `slope`/`hwSlope` 参与 `ewPlace`。
4. **WebGL 资源释放**：所有新生成的 `BufferGeometry` 与 `InstancedMesh` 必须经过传入的 `track()` 注册，防止参数频繁拖拽时显存泄漏。

---

## 五、 分阶段实施路线与验证策略

| 阶段 | 改造范围 | 涉及文件 | 对应验证命令 |
| :--- | :--- | :--- | :--- |
| **Phase 1**<br>紧固件去耦合 | 抽离纯参数化 `FastenerBatcher`；`BoltsPart` 退化为业务映射适配器 | `src/model/parts/bolts.ts`、`src/model/geometry/fastener-batcher.ts`（新增） | `yarn test tests/bolt-geometry.test.mjs`<br>`yarn test tests/nut-geometry.test.mjs`<br>`yarn test tests/module-washer.test.mjs` |
| **Phase 2**<br>开孔几何统一 | 合并 `drilled-section-geometry.ts` 三个开孔函数与 `purlin-connector-geometry.ts` 长圆孔逻辑，推出 `createMemberGeometry` 与 `createPlateWithHoles` | `src/model/geometry/drilled-section-geometry.ts`、`src/model/geometry/section-geometry.ts`、`src/model/geometry/purlin-connector-geometry.ts` | `yarn test tests/drilled-section.test.mjs`<br>`yarn test tests/drilled-clipping-caps.test.mjs`<br>`yarn test tests/purlin-connector.test.mjs` |
| **Phase 3**<br>通用连接件与大件包装 | 引入 `StructuralMemberPart` 与连接件 `PlateSegmentSpec` / `BoltMountPoint`；迁移 `BeamPart`、`PurlinPart`、`PostPart`、`BracePart`、`PurlinClipPart`、`PurlinConnectorPart` | `src/model/parts/*.ts`、`src/model/part-options.ts`、`src/model/bracket.ts` | `yarn test tests/purlin-clip.test.mjs`<br>`yarn test tests/concrete-pile.test.mjs`<br>`yarn test tests/tie-joint-spec.test.mjs` |
| **Phase 4**<br>截面扩展与全量回归 | 放开 `MemberSections` 的 `ChannelSection` 限制；在 `section-spec.ts` 扩展方/矩管、圆管解析及单测 | `src/domain/design-types.ts`、`src/domain/specs/section-spec.ts`、`src/config/catalogs.ts` | `yarn test`<br>`yarn build` |

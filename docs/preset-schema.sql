-- SQL Server 2016 及以上。一个 DrawingPreset 对应一张图纸的一个业务版本。
-- [number]、[version] 和 presetCode 共同标识图纸。业务列名与前端对象一致。
-- 长度单位 mm，角度单位 °，坡度单位 %。在新库或尚未创建这些表的库执行一次。
SET XACT_ABORT ON;
BEGIN TRANSACTION;

CREATE TABLE dbo.FT_Project (
    drawingId bigint IDENTITY(1, 1) NOT NULL PRIMARY KEY,
    presetCode varchar(20) NOT NULL, -- 如 A、B，对应 PRESETS 的键

    -- 项目与规范环境，按图纸版本保存当时的资料
    [number] nvarchar(50) NOT NULL,
    [version] nvarchar(30) NOT NULL,
    [name] nvarchar(200) NOT NULL,
    customer nvarchar(200) NOT NULL,
    productType smallint NOT NULL,
    tradeTerm varchar(10) NOT NULL,
    country nvarchar(100) NOT NULL,
    longitude decimal(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    latitude decimal(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    designStandard varchar(32) NOT NULL,
    designMethod varchar(10) NOT NULL,
    terrainCategory char(1) NOT NULL CHECK (terrainCategory IN ('1','2','3','4','5')),
    buildingCategory tinyint NOT NULL CHECK (buildingCategory BETWEEN 1 AND 4),
    windSpeed decimal(12,6) NOT NULL,     -- m/s
    snowPressure decimal(12,6) NOT NULL,  -- kN/m²
    elevation decimal(12,4) NOT NULL,     -- m
    airDensity decimal(12,6) NOT NULL,    -- kg/m³
    designLife smallint NOT NULL CHECK (designLife > 0), -- 年
    corrosivityCategory char(2) NOT NULL,

    -- 下拉的编码或用户手填的表面处理文字
    moduleFastenerFinish nvarchar(200) NOT NULL,
    otherFastenerFinish nvarchar(200) NOT NULL,
    postFinish nvarchar(200) NOT NULL,
    otherFinish nvarchar(200) NOT NULL,
    zamSmallPartFinish nvarchar(200) NOT NULL,
    smallPartFinish nvarchar(200) NOT NULL,
    pileFinish nvarchar(200) NOT NULL,
    roundRodFinish nvarchar(200) NOT NULL,

    -- 组件、阵列与固定方式
    modL int NOT NULL,
    modW int NOT NULL,
    modT smallint NOT NULL,
    modPower decimal(12,3) NOT NULL, -- Wp
    modWeight decimal(12,3) NOT NULL, -- kg
    hole int NOT NULL,
    [rows] tinyint NOT NULL CHECK ([rows] IN (2,3)),
    fix varchar(10) NOT NULL CHECK (fix IN ('bolt','clamp')),
    serratedWasher bit NOT NULL,
    clampL smallint NOT NULL,

    -- 安装位置、地形与斜撑
    pileFoundationType char(1) NOT NULL,
    pilePostSegmented bit NOT NULL DEFAULT (0), -- 桩柱是否分段
    pedestalHeight decimal(12, 4) NOT NULL DEFAULT (0), -- 水泥台高度（mm），0 表示未设置
    screwLengthF int NOT NULL DEFAULT (2000), -- 前螺旋桩含锥尖总长（mm）
    screwLengthR int NOT NULL DEFAULT (2000), -- 后螺旋桩含锥尖总长（mm）
    screwInsertF int NOT NULL DEFAULT (300), -- 前圆管柱插入桩口深度（mm）
    screwInsertR int NOT NULL DEFAULT (300), -- 后圆管柱插入桩口深度（mm）
    tilt decimal(6,3) NOT NULL CHECK (tilt BETWEEN 5 AND 60),
    roofType tinyint NOT NULL DEFAULT (0) CHECK (roofType IN (0,1)), -- 0 单坡，1 人字顶
    innerPostSpacing int NOT NULL DEFAULT (0), -- 两坡内侧立柱水平中心距，单坡可保留上次间距
    h0 int NOT NULL,
    span int NOT NULL,
    embed int NOT NULL,
    slopeNS decimal(6,3) NOT NULL,
    slopeEW decimal(6,3) NOT NULL,
    alongSlope bit NOT NULL,
    [outer] bit NOT NULL,
    braceHF int NOT NULL,
    braceHR int NOT NULL,
    braceTopF int NOT NULL,
    braceTopR int NOT NULL,
    braceOutF int NOT NULL,
    braceOutR int NOT NULL,
    beamTieEnabled bit NOT NULL, -- 当前图纸是否启用斜梁拉杆，各排布共用

    updatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    rowVer rowversion NOT NULL,
    CONSTRAINT CK_FT_Project_InnerPostSpacing CHECK (innerPostSpacing > 0 OR (roofType = 0 AND innerPostSpacing = 0)),
    CONSTRAINT UQ_FT_Project_BusinessKey UNIQUE ([number], [version], presetCode)
);

-- layouts[]：layoutId 是稳定标识，layoutNo 从 1 开始，决定数组顺序。
CREATE TABLE dbo.FT_Layout (
    layoutId bigint IDENTITY(1, 1) NOT NULL PRIMARY KEY,
    drawingId bigint NOT NULL REFERENCES dbo.FT_Project(drawingId) ON DELETE CASCADE,
    layoutNo int NOT NULL CHECK (layoutNo > 0),
    quantity int NOT NULL CHECK (quantity > 0),
    cols int NOT NULL CHECK (cols > 0),
    pitchEnd int NOT NULL,
    pitch int NOT NULL,
    purlinCutMode varchar(10) NOT NULL CHECK (purlinCutMode IN ('auto','custom')),
    postTieF varchar(10) NOT NULL CHECK (postTieF IN ('none','ends','all','custom')),
    postTieR varchar(10) NOT NULL CHECK (postTieR IN ('none','ends','all','custom')),
    beamTies varchar(10) NOT NULL DEFAULT 'ends' CHECK (beamTies IN ('none','ends','all','custom')),
    purlinTies varchar(10) NOT NULL CHECK (purlinTies IN ('none','all','inner','custom')),

    -- 从西到东的各段檩条净长（mm），例如 [5650,3950]。接口写入时校验每项为正数。
    purlinCutLengths nvarchar(max) NOT NULL DEFAULT N'[]'
        CHECK (ISJSON(purlinCutLengths) = 1 AND LEFT(LTRIM(purlinCutLengths), 1) = N'['),

    -- 各组拉杆分别保存逐跨安装标记，第 1 项对应第 1 跨。接口校验每项为 0 或 1。
    -- 前排立柱拉杆，例如 [1,0,1]。保留每个数组自身的长度和末尾的 0。
    postTieSpansF nvarchar(max) NOT NULL DEFAULT N'[]'
        CHECK (ISJSON(postTieSpansF) = 1 AND LEFT(LTRIM(postTieSpansF), 1) = N'['),
    -- 后排立柱拉杆
    postTieSpansR nvarchar(max) NOT NULL DEFAULT N'[]'
        CHECK (ISJSON(postTieSpansR) = 1 AND LEFT(LTRIM(postTieSpansR), 1) = N'['),
    -- 斜梁拉杆，1 表示该跨安装一对交叉拉杆
    beamTieSpans nvarchar(max) NOT NULL DEFAULT N'[]'
        CHECK (ISJSON(beamTieSpans) = 1 AND LEFT(LTRIM(beamTieSpans), 1) = N'['),
    -- 檩条拉杆
    purlinTieSpans nvarchar(max) NOT NULL DEFAULT N'[]'
        CHECK (ISJSON(purlinTieSpans) = 1 AND LEFT(LTRIM(purlinTieSpans), 1) = N'['),
    CONSTRAINT UQ_FT_Layout_Order UNIQUE (drawingId, layoutNo)
);

-- 每行对应 layout[category][memberKey] = { section, material }。
-- members 为计算下料长度的大件，accessories 为按规格计件的小件。
-- 导入时分别遍历两组，导出时按 category 还原。构件下料长度和用量由排布计算。
-- 前桩、后桩分别使用 pileF、pileR，与 postF、postR 独立保存。
-- 斜撑、立柱、斜梁及檩条拉杆分别使用 braceTie、postTie、beamTie、purlinTie。
-- 水泥台桩底板和加强筋分别使用 pedestalPlate、pedestalWing，按排布独立保存规格和材质。
-- 双立柱螺旋桩排布保留前后记录，读取时保留原值。编辑 section 或 material 时，postF 与 postR、pileF 与 pileR 各自双向同步所改字段。
-- 前后桩长及插入深度仍分别设置。单立柱排布只保存前侧的 postF、pileF。
-- 螺旋桩的铰链连接器使用 hingeConnector，规格由圆管柱外径确定。
-- 螺旋桩的斜撑和立柱拉杆共用抱箍规格，hoopA、hoopB 分别保存带 A、B 前缀的规格及各自的材质（默认 Q235B）。
-- 立柱拉杆连接件使用 postTieConnector，按柱径匹配规格，材质单独保存（默认 Q235B）。
-- 前后柱径不同时，抱箍、铰链连接器和立柱拉杆连接件的 section 按前、后顺序用 ' / ' 分隔。其他基础的斜撑连接板使用 braceConnector。
-- 螺旋桩橡胶垫圈 pileSeal、叶片 pileBlade、加强板 pilePad 各占一行，分别保存规格和材质。
-- pileSeal.material 固定为 EPDM，section 按桩外径匹配，前后桩异径时按前、后顺序用 ' / ' 分隔两种尺寸。
-- pileBlade 和 pilePad 的材质均默认为 Q235B，可分别修改。
CREATE TABLE dbo.FT_Member (
    layoutId bigint NOT NULL REFERENCES dbo.FT_Layout(layoutId) ON DELETE CASCADE,
    memberKey varchar(32) NOT NULL,
    section nvarchar(100) NOT NULL,
    material nvarchar(100) NOT NULL,
    category varchar(16) NOT NULL,
    PRIMARY KEY (layoutId, memberKey),
    CONSTRAINT CK_FT_Member_Category CHECK (
        (category = 'members' AND memberKey IN (
            'postF', 'postR', 'pileF', 'pileR', 'beam', 'purlin',
            'braceF', 'braceR', 'braceOF', 'braceOR', 'braceTie', 'postTie', 'beamTie', 'purlinTie'
        )) OR
        (category = 'accessories' AND memberKey IN (
            'purlinClip', 'purlinConnector', 'braceConnector', 'hoopA', 'hoopB', 'hingeConnector',
            'postTieConnector', 'pileSeal', 'pileBlade', 'pilePad', 'pedestalPlate', 'pedestalWing'
        ))
    )
);

COMMIT TRANSACTION;

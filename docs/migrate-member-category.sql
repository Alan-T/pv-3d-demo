-- SQL Server 2019。仅适用于已按旧版 preset-schema.sql 建表的数据库。
-- 已有分类的库也可执行此脚本，扩展斜撑拉杆、螺旋桩小件、水泥台桩底板及加强筋的构件键。
-- 在 SSMS 或 sqlcmd 中按顺序执行整个脚本，GO 使后续语句能引用新增列。
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.FT_Member', 'category') IS NULL
    ALTER TABLE dbo.FT_Member ADD category varchar(16) NULL;
GO

IF OBJECT_ID('dbo.CK_FT_Member_Category', 'C') IS NOT NULL
    ALTER TABLE dbo.FT_Member DROP CONSTRAINT CK_FT_Member_Category;

IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('dbo.FT_Member') AND name = 'category' AND is_nullable = 1
)
BEGIN
    UPDATE dbo.FT_Member
    SET category = CASE
        WHEN memberKey IN (
            'purlinClip', 'purlinConnector', 'braceConnector', 'hoopA', 'hoopB', 'hingeConnector',
            'postTieConnector', 'pileSeal', 'pileBlade', 'pilePad', 'pedestalPlate', 'pedestalWing'
        ) THEN 'accessories'
        ELSE 'members'
    END
    WHERE category IS NULL;

    ALTER TABLE dbo.FT_Member ALTER COLUMN category varchar(16) NOT NULL;
END;

-- 同时检查旧数据，遇到未识别的构件键或分类冲突时回滚。
ALTER TABLE dbo.FT_Member WITH CHECK ADD CONSTRAINT CK_FT_Member_Category CHECK (
    (category = 'members' AND memberKey IN (
        'postF', 'postR', 'pileF', 'pileR', 'beam', 'purlin',
        'braceF', 'braceR', 'braceOF', 'braceOR', 'braceTie', 'postTie', 'beamTie', 'purlinTie'
    )) OR
    (category = 'accessories' AND memberKey IN (
        'purlinClip', 'purlinConnector', 'braceConnector', 'hoopA', 'hoopB', 'hingeConnector',
        'postTieConnector', 'pileSeal', 'pileBlade', 'pilePad', 'pedestalPlate', 'pedestalWing'
    ))
);

COMMIT TRANSACTION;

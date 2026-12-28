-- SQL Server 2019。仅适用于已按旧版 preset-schema.sql 建表的数据库。
-- 在 SSMS 或 sqlcmd 中按顺序执行整个脚本，GO 使后续语句能引用新增列。
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.FT_Member', 'category') IS NULL
    ALTER TABLE dbo.FT_Member ADD category varchar(16) NULL;
GO

IF OBJECT_ID('dbo.CK_FT_Member_Category', 'C') IS NULL
BEGIN
    UPDATE dbo.FT_Member
    SET category = CASE
        WHEN memberKey IN ('purlinClip', 'purlinConnector', 'braceConnector') THEN 'accessories'
        ELSE 'members'
    END
    WHERE category IS NULL;

    ALTER TABLE dbo.FT_Member ALTER COLUMN category varchar(16) NOT NULL;
    -- 同时检查旧数据，遇到未识别的构件键或分类冲突时回滚。
    ALTER TABLE dbo.FT_Member WITH CHECK ADD CONSTRAINT CK_FT_Member_Category CHECK (
        (category = 'members' AND memberKey IN (
            'postF', 'postR', 'pileF', 'pileR', 'beam', 'purlin',
            'braceF', 'braceR', 'braceOF', 'braceOR', 'postTie', 'beamTie', 'purlinTie'
        )) OR
        (category = 'accessories' AND memberKey IN ('purlinClip', 'purlinConnector', 'braceConnector'))
    );
END;

COMMIT TRANSACTION;

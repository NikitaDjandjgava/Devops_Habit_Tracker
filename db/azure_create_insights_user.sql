IF DATABASE_PRINCIPAL_ID(N'insights_login') IS NULL
BEGIN
    CREATE USER [insights_login] FOR LOGIN [insights_login];
END;
GO

IF IS_ROLEMEMBER(N'db_owner', N'insights_login') <> 1
BEGIN
    ALTER ROLE [db_owner] ADD MEMBER [insights_login];
END;
GO

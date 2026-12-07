IF DATABASE_PRINCIPAL_ID(N'habits_login') IS NULL
BEGIN
    CREATE USER [habits_login] FOR LOGIN [habits_login];
END;
GO

IF IS_ROLEMEMBER(N'db_owner', N'habits_login') <> 1
BEGIN
    ALTER ROLE [db_owner] ADD MEMBER [habits_login];
END;
GO

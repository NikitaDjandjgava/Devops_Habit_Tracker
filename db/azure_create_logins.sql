IF NOT EXISTS (SELECT 1 FROM sys.sql_logins WHERE name = N'habits_login')
BEGIN
    CREATE LOGIN [habits_login] WITH PASSWORD = '$(HABITS_DB_PASSWORD)';
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.sql_logins WHERE name = N'insights_login')
BEGIN
    CREATE LOGIN [insights_login] WITH PASSWORD = '$(INSIGHTS_DB_PASSWORD)';
END;
GO

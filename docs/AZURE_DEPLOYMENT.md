# Azure setup and deployment

This runbook prepares the student-owned Azure resources. It has been partially
run: the `Microsoft.Sql` provider is registered and SQL Server
`ndjandjgava-ieu2024-sql-belgiumcentral` exists in Belgium Central. Its
application databases, firewall rules, logins, container apps, static website,
and deployment identity are not yet configured. Run remaining commands in
**Windows PowerShell**; do not send passwords or tokens in chat or commit them.

The GitHub repository remains private. The two GHCR container packages need to
be public so Container Apps can pull them without a registry credential.

## 1. Confirm Azure CLI access and the region

Install/update Azure CLI and the Container Apps extension, then sign in and
select the subscription you intend to use:

```powershell
az extension add --name containerapp --upgrade
az login
az account list --output table
az account set --subscription '<your-subscription-id>'
az account show --query '{name:name, subscription:id, tenant:tenantId}' --output table
az account list-locations --query '[].name' --output table
```

The SQL Server was created in `belgiumcentral` (Belgium Central), an allowed
region for this subscription. Germany West Central did not accept new SQL
servers. Check service-specific availability and costs before creating the
other regional resources; keep them in Belgium Central unless a service or
assignment constraint requires otherwise. The existing resource group
`rg-nikita` is used; these steps do not create or rename a resource group.

```powershell
$prefix = 'ndjandjgava-ieu2024'
$resourceGroup = 'rg-nikita'
$location = 'belgiumcentral'
$sqlServer = "$prefix-sql-belgiumcentral"
$habitsDb = "$prefix-habits-db"
$insightsDb = "$prefix-insights-db"
$containerEnv = "$prefix-env"
$habitsApp = "$prefix-habits"
$insightsApp = "$prefix-insights"
$storageAccount = 'ndjandjgavaieu2024ui'
$identityName = "$prefix-github"

$resourceGroupId = az group show --name $resourceGroup --query id --output tsv
az resource list --resource-group $resourceGroup --output table
```

Review the listed resources before creating anything. Reuse an existing
resource with the intended name or choose a compliant unused name; do not
create a second copy of an existing service or database.

## 2. Verify SQL Server and create the two databases

The SQL Server already exists; do not run `az sql server create` again. Verify
it and make the administrator password available to `sqlcmd` in this PowerShell
process. If the password environment variable is absent (for example, in a new
terminal), re-enter the password you set when creating the server.

```powershell
$sqlAdmin = 'sqladmin'
if ([string]::IsNullOrWhiteSpace($env:SQL_ADMIN_PASSWORD)) {
    $sqlAdminSecure = Read-Host 'SQL administrator password' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sqlAdminSecure)
    try {
        $env:SQL_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    }
}

az sql server show `
  --name $sqlServer `
  --resource-group $resourceGroup `
  --query "{name:name,location:location,fullyQualifiedDomainName:fullyQualifiedDomainName}" `
  --output table
```

Create two General Purpose, serverless databases using the free-limit allowance.
The free allowance and supported serverless settings depend on the subscription;
check the result in the Azure portal before continuing.

```powershell
az sql db create --resource-group $resourceGroup --server $sqlServer `
  --name $habitsDb --edition GeneralPurpose --compute-model Serverless `
  --family Gen5 --capacity 1 --min-capacity 0.5 --auto-pause-delay 60 `
  --use-free-limit true

az sql db create --resource-group $resourceGroup --server $sqlServer `
  --name $insightsDb --edition GeneralPurpose --compute-model Serverless `
  --family Gen5 --capacity 1 --min-capacity 0.5 --auto-pause-delay 60 `
  --use-free-limit true
```

Allow Azure-hosted services to reach SQL Server. Add your current public IP
temporarily if you will run `sqlcmd` from this computer:

```powershell
az sql server firewall-rule create --resource-group $resourceGroup `
  --server $sqlServer --name AllowAzureServices `
  --start-ip-address 0.0.0.0 --end-ip-address 0.0.0.0
$myIp = (Invoke-RestMethod -Uri 'https://api.ipify.org').Trim()
az sql server firewall-rule create --resource-group $resourceGroup `
  --server $sqlServer --name TemporaryStudentSetup `
  --start-ip-address $myIp --end-ip-address $myIp
```

Create secure service passwords. Avoid apostrophes because the following SQL
scripts use SQLCMD variables. Keep the two passwords distinct. Install the
Microsoft `sqlcmd` utility if it is not already available.

```powershell
foreach ($name in @('HABITS_DB_PASSWORD', 'INSIGHTS_DB_PASSWORD')) {
    $secure = Read-Host "Set $name" -AsSecureString
    $secretPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        [Environment]::SetEnvironmentVariable(
          $name,
          [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPtr),
          'Process'
        )
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPtr)
    }
}

$sqlFqdn = "$sqlServer.database.windows.net"
sqlcmd -S $sqlFqdn -U $sqlAdmin -P $env:SQL_ADMIN_PASSWORD -d master `
  -v "HABITS_DB_PASSWORD=$env:HABITS_DB_PASSWORD" `
     "INSIGHTS_DB_PASSWORD=$env:INSIGHTS_DB_PASSWORD" `
  -i db/azure_create_logins.sql
sqlcmd -S $sqlFqdn -U $sqlAdmin -P $env:SQL_ADMIN_PASSWORD -d $habitsDb `
  -i db/azure_create_habits_user.sql
sqlcmd -S $sqlFqdn -U $sqlAdmin -P $env:SQL_ADMIN_PASSWORD -d $insightsDb `
  -i db/azure_create_insights_user.sql

az sql server firewall-rule delete --resource-group $resourceGroup `
  --server $sqlServer --name TemporaryStudentSetup
```

Do not delete `AllowAzureServices`: it is needed for the Container Apps to
connect to Azure SQL. Migrations create the application tables when each
service starts.

## 3. Create Container Apps and static website hosting

The environment command creates the single Log Analytics workspace used by the
Container Apps environment. The initial hello-world image is only a placeholder;
the main-branch workflow replaces it with the service images.

```powershell
az containerapp env create --name $containerEnv `
  --resource-group $resourceGroup --location $location

az containerapp create --name $habitsApp --resource-group $resourceGroup `
  --environment $containerEnv `
  --image mcr.microsoft.com/azuredocs/containerapps-helloworld:latest `
  --target-port 80 --ingress external --min-replicas 0 --max-replicas 1

az containerapp create --name $insightsApp --resource-group $resourceGroup `
  --environment $containerEnv `
  --image mcr.microsoft.com/azuredocs/containerapps-helloworld:latest `
  --target-port 80 --ingress external --min-replicas 0 --max-replicas 1

az storage account create --name $storageAccount `
  --resource-group $resourceGroup --location $location `
  --sku Standard_LRS --kind StorageV2 --min-tls-version TLS1_2 `
  --allow-blob-public-access false

az storage blob service-properties update --account-name $storageAccount `
  --static-website --index-document index.html --404-document 404.html
az storage account show --name $storageAccount --resource-group $resourceGroup `
  --query primaryEndpoints.web --output tsv
```

The storage website endpoint is public by design. Only the static UI is hosted
there; databases and service configuration are not placed in the website.

## 4. Configure GitHub OIDC

Create a user-assigned managed identity, grant it Contributor only on the
assignment resource group, and trust only pushes to this repository's `main`
branch:

```powershell
az identity create --name $identityName --resource-group $resourceGroup `
  --location $location
$identity = az identity show --name $identityName `
  --resource-group $resourceGroup | ConvertFrom-Json

az role assignment create --assignee-object-id $identity.principalId `
  --assignee-principal-type ServicePrincipal --role Contributor `
  --scope $resourceGroupId

az identity federated-credential create --name github-main `
  --identity-name $identityName --resource-group $resourceGroup `
  --issuer 'https://token.actions.githubusercontent.com' `
  --subject 'repo:NikitaDjandjgava/Devops_Habit_Tracker:ref:refs/heads/main' `
  --audiences 'api://AzureADTokenExchange'
```

In the repository's **Settings → Secrets and variables → Actions**, create these
repository secrets using the displayed identity values and the same two service
passwords used when creating SQL logins:

| Secret | Value |
|---|---|
| `AZURE_CLIENT_ID` | `$identity.clientId` |
| `AZURE_TENANT_ID` | Tenant ID from `az account show` |
| `AZURE_SUBSCRIPTION_ID` | Subscription ID from `az account show` |
| `HABITS_DB_PASSWORD` | Password for `habits_login` |
| `INSIGHTS_DB_PASSWORD` | Password for `insights_login` |

Do not create a client secret; Actions authenticates with OIDC. Give the
professor the assignment-required Reader access to this resource group using
their confirmed object ID:

```powershell
$professorObjectId = '<confirmed-professor-object-id>'
az role assignment create --assignee-object-id $professorObjectId `
  --assignee-principal-type User --role Reader --scope $resourceGroupId
```

Do not grant Contributor at subscription scope.

## 5. Enable safe main-branch deployment

On the first main-branch workflow run, CI builds and pushes both images to GHCR.
If the Azure prerequisites are not ready, leave the deployment gate disabled.
Make both newly-created GHCR packages public in their package settings after
the first image push; this changes package visibility, not repository
visibility.

Only after resources, OIDC, GitHub secrets, and public GHCR packages are ready,
add the repository Actions variable `AZURE_DEPLOY_ENABLED` with value `true`.
The deploy job runs only on a push to `main` and only after the test and image
jobs succeed. A subsequent main-branch push is needed to trigger deployment if
the first push occurred while the gate was disabled.

The workflow deploys SHA-tagged images, sets the apps to zero minimum and one
maximum replica, stores each database URL as a Container App secret, publishes
the generated UI configuration to the `$web` container, and waits up to six
minutes for each `/health` endpoint. A failed health check fails the workflow.

After a successful run, record the static website URL, both service URLs, and
the successful workflow run as assignment evidence. Verify both live endpoints
in a browser and confirm the services report the expected commit SHA.

The current habits image contains migrations `001` and `002`. Its first rollout
will apply both in sequence, so it cannot produce a before/after evidence pair
showing existing rows migrated by `002`. If the rubric requires that evidence,
deploy an `001`-only revision first, create and record real habits, then deploy
the revision containing `002` and record the preserved rows and populated color.
Do not claim migration data-preservation evidence unless both snapshots are
captured.

## Naming reference

| Resource | Name |
|---|---|
| Resource group | `rg-nikita` (existing) |
| SQL Server | `ndjandjgava-ieu2024-sql` |
| Habits / insights databases | `ndjandjgava-ieu2024-habits-db` / `ndjandjgava-ieu2024-insights-db` |
| Container Apps environment | `ndjandjgava-ieu2024-env` |
| Container Apps | `ndjandjgava-ieu2024-habits` / `ndjandjgava-ieu2024-insights` |
| Static website storage | `ndjandjgavaieu2024ui` |
| GitHub OIDC identity | `ndjandjgava-ieu2024-github` |

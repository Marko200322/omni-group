# Deploy Omni Group na VPS (SSH + Docker Compose prod + Caddy TLS)
#Requires -Version 5.1
<#
.SYNOPSIS
  Deploy na VPS. Ako postoji deploy-secrets.local/deploy.config.json, ucitava host/domene/SSH i patch-uje env.

.EXAMPLE
  # Prod-safe (bez migrate/seed/postgres recreate):
  .\scripts\deploy-to-vps.ps1 -VpsHost 5.189.184.103 -SiteDomain omnigrouptech.com -SafeDeploy

  # Sa config fajlom (auto-detect):
  .\scripts\deploy-to-vps.ps1 -SafeDeploy -SkipSeed

  # Pun first-time deploy (migrate + seed):
  .\scripts\deploy-to-vps.ps1 -VpsHost ... -SiteDomain ...
#>
param(
  [string]$VpsHost = '',
  [string]$SiteDomain = '',
  [string]$VpsUser = 'root',
  [string]$ApiDomain = '',
  [string]$RemotePath = '/opt/omni-group',
  [string]$SshKey = '',
  [string]$SshPassword = '',
  [string]$ConfigPath = '',
  [ValidateSet('v2', 'v3', 'v4', 'v5', 'v6')]
  [string]$Phase = 'v2',
  [ValidateSet('lean', 'full')]
  [string]$ProdMode = 'lean',
  [ValidateSet('M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6')]
  [string]$FactoryPhase = 'M0',
  [int]$MonthlyBudgetEur = 0,
  [switch]$SkipBuild,
  [switch]$SkipUpload,
  [switch]$SkipPrepare,
  [switch]$SkipSeed,
  [switch]$SafeDeploy,
  [switch]$FreshWipe,
  [switch]$DryRun,
  # Staging on a host that already has nginx/Caddy on 80/443 (e.g. nexora): skip Omni Caddy TLS profile.
  [switch]$SkipTls
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$atinaRoot = Join-Path $repoRoot 'atina-platform\atina'
$secretsDir = Join-Path $repoRoot 'deploy-secrets.local'
. (Join-Path $PSScriptRoot 'vps-remote.ps1')

$deployConfig = $null
if (-not $ConfigPath) {
  $defaultConfig = Join-Path $secretsDir 'deploy.config.json'
  if (Test-Path $defaultConfig) { $ConfigPath = $defaultConfig }
}

if ($ConfigPath -and (Test-Path $ConfigPath)) {
  . (Join-Path $PSScriptRoot 'prod-lean-profile.ps1')
  . (Join-Path $PSScriptRoot 'prod-budget-profile.ps1')
  . (Join-Path $PSScriptRoot 'prod-factory-phase.ps1')
  . (Join-Path $PSScriptRoot 'deploy-config-env.ps1')
  . (Join-Path $PSScriptRoot 'warm-lean-profile.ps1')

  $deployConfig = Get-Content $ConfigPath -Raw | ConvertFrom-Json

  if ($deployConfig.vpsHost) { $VpsHost = $deployConfig.vpsHost.Trim() }
  if ($deployConfig.vpsUser) { $VpsUser = $deployConfig.vpsUser.Trim() }
  if ($deployConfig.siteDomain) { $SiteDomain = $deployConfig.siteDomain.Trim() }
  if ($deployConfig.remotePath) { $RemotePath = $deployConfig.remotePath.Trim() }
  if ($deployConfig.sshKeyPath) { $SshKey = $deployConfig.sshKeyPath.Trim() }
  if ($deployConfig.sshPassword) { $SshPassword = $deployConfig.sshPassword }
  if ($deployConfig.phase) { $Phase = "$($deployConfig.phase)".Trim() }
  if ($deployConfig.prodMode -and $deployConfig.prodMode.Trim()) {
    $ProdMode = $deployConfig.prodMode.Trim().ToLower()
  }

  $factoryPhaseRaw = if ($deployConfig.factoryPhase) { $deployConfig.factoryPhase } else { $FactoryPhase }
  $factoryAuto = $false
  if ($deployConfig.factoryPhaseAuto -eq $true) { $factoryAuto = $true }
  if ("$($deployConfig.factoryPhase)".Trim().ToUpper() -eq 'AUTO') { $factoryAuto = $true; $factoryPhaseRaw = 'M6' }
  $FactoryPhase = Resolve-FactoryPhase $factoryPhaseRaw
  if ($FactoryPhase -eq 'AUTO') { $FactoryPhase = 'M6'; $factoryAuto = $true }
  if (($FactoryPhase -eq 'M6' -or $factoryAuto) -and $ProdMode -eq 'lean') {
    Write-Host 'M6/AUTO factory: auto-switch prodMode lean -> full' -ForegroundColor Yellow
    $ProdMode = 'full'
  }

  if ($MonthlyBudgetEur -le 0) {
    $MonthlyBudgetEur = Resolve-MonthlyBudgetEur $deployConfig.monthlyBudgetEur
  }
}

if ([string]::IsNullOrWhiteSpace($VpsHost)) {
  throw 'Obavezno: -VpsHost ili deploy-secrets.local/deploy.config.json sa vpsHost'
}
if ([string]::IsNullOrWhiteSpace($SiteDomain)) {
  throw 'Obavezno: -SiteDomain ili deploy.config.json sa siteDomain'
}

if (-not $ApiDomain) {
  if ($deployConfig -and $deployConfig.apiDomain -and $deployConfig.apiDomain.Trim()) {
    $ApiDomain = $deployConfig.apiDomain.Trim()
  } elseif ($SiteDomain -match '^api\.') {
    $ApiDomain = $SiteDomain
  } else {
    $ApiDomain = "api.$SiteDomain"
  }
}

if (-not $SshKey -and -not $SshPassword) {
  Write-Host 'Napomena: bez sshKeyPath i sshPassword — SSH ce traziti lozinku interaktivno.' -ForegroundColor Yellow
}

$session = $null

try {
  Write-Host '=== Deploy to VPS ===' -ForegroundColor Cyan
  if ($deployConfig) { Write-Host "  Config: $ConfigPath" -ForegroundColor DarkGray }
  Write-Host "  Host: $VpsUser@$VpsHost"
  Write-Host "  Auth: $(if ($SshKey) { 'SSH kljuc' } elseif ($SshPassword) { 'lozinka (Posh-SSH)' } else { 'interaktivno' })"
  Write-Host "  Site: https://$SiteDomain"
  Write-Host "  API:  https://$ApiDomain"
  if ($SafeDeploy) { Write-Host '  Mode: SAFE (web + atina-api only, no migrate/seed)' -ForegroundColor Green }
  Write-Host ''

  if (-not $SkipPrepare) {
    $prepArgs = @{
      SiteDomain       = $SiteDomain
      ApiDomain        = $ApiDomain
      Phase            = $Phase
      ProdMode         = $ProdMode
      FactoryPhase     = $FactoryPhase
    }
    if ($MonthlyBudgetEur -gt 0) { $prepArgs.MonthlyBudgetEur = $MonthlyBudgetEur }
    if ($DryRun) { $prepArgs.DryRun = $true }
    & (Join-Path $PSScriptRoot 'prepare-vps-prod.ps1') @prepArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    if ($deployConfig -and -not $DryRun) {
      Invoke-DeployConfigProdPipeline -Config $deployConfig -RepoRoot $repoRoot -SiteDomain $SiteDomain `
        -ApiDomain $ApiDomain -Phase $Phase -ProdMode $ProdMode -FactoryPhase $FactoryPhase `
        -MonthlyBudgetEur $(if ($MonthlyBudgetEur -gt 0) { $MonthlyBudgetEur } else { Resolve-MonthlyBudgetEur $deployConfig.monthlyBudgetEur })
    }
  }

  $adminPass = $null
  $atinaEnvPath = Join-Path $atinaRoot '.env.vps.prod'
  if (Test-Path $atinaEnvPath) {
    foreach ($line in Get-Content $atinaEnvPath) {
      if ($line -match '^ADMIN_PASSWORD=(.*)$') { $adminPass = $Matches[1].Trim(); break }
    }
  }

  if ($FreshWipe) {
    Write-Host '== Fresh wipe (stop stack, remove images/volumes, delete remote dir) ==' -ForegroundColor Yellow
    $wipeCmd = @"
set -e
if [ -d '$RemotePath' ] && [ -f '$RemotePath/docker-compose.prod.yml' ]; then
  cd '$RemotePath'
  if [ -f .env.docker.prod ]; then
    docker compose -f docker-compose.prod.yml --env-file .env.docker.prod down --rmi all -v --remove-orphans || true
  else
    docker compose -f docker-compose.prod.yml down --rmi all -v --remove-orphans || true
  fi
fi
rm -rf '$RemotePath'
mkdir -p '$RemotePath'
echo 'Fresh wipe done: $RemotePath'
"@
    $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
      -SshPassword $SshPassword -Command $wipeCmd -TimeOutSeconds 600 -DryRun:$DryRun -Session $session
  }

  $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
    -SshPassword $SshPassword -Command "mkdir -p $RemotePath" -DryRun:$DryRun -Session $session

  if (-not $SkipUpload) {
    $session = Sync-VpsRemoteDirectory -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
      -SshPassword $SshPassword -LocalRoot $repoRoot -RemotePath $RemotePath -DryRun:$DryRun -Session $session
  } else {
    Write-Host 'SkipUpload: assuming code already on VPS (e.g. staging-pack-upload.py)' -ForegroundColor Yellow
  }

  # Tar sync excludes env files — push local prepared prod env explicitly
  if (-not $DryRun) {
    $envUploads = @(
      @{ Local = (Join-Path $repoRoot '.env.vps.prod'); Remote = "$RemotePath/.env.vps.prod" },
      @{ Local = (Join-Path $atinaRoot '.env.vps.prod'); Remote = "$RemotePath/atina-platform/atina/.env.vps.prod" },
      @{ Local = (Join-Path $repoRoot 'apps\omnigroup-web\.env.vps.production'); Remote = "$RemotePath/apps/omnigroup-web/.env.vps.production" }
    )
    foreach ($item in $envUploads) {
      if (-not (Test-Path $item.Local)) { continue }
      if ($SshKey) {
        & scp -o StrictHostKeyChecking=accept-new -i $SshKey $item.Local "${VpsUser}@${VpsHost}:$($item.Remote)"
        if ($LASTEXITCODE -ne 0) { throw "scp env failed: $($item.Local)" }
      } elseif ($SshPassword) {
        Ensure-PoshSshModule
        if (-not $session) {
          $session = Connect-VpsSession -VpsHost $VpsHost -VpsUser $VpsUser -SshPassword $SshPassword
        }
        $cred = Get-VpsCredential -User $VpsUser -Password $SshPassword
        $remoteDir = ($item.Remote -replace '\\', '/')
        if ($remoteDir -match '^(.*)/[^/]+$') { $remoteDir = $Matches[1] }
        Set-SCPItem -ComputerName $VpsHost -Credential $cred -AcceptKey -Path $item.Local -Destination $remoteDir -ErrorAction Stop
      } else {
        & scp -o StrictHostKeyChecking=accept-new $item.Local "${VpsUser}@${VpsHost}:$($item.Remote)"
        if ($LASTEXITCODE -ne 0) { throw "scp env failed: $($item.Local)" }
      }
    }
    Write-Host 'Prod env files uploaded to VPS' -ForegroundColor DarkGray
  }

  $envCopy = @"
cd $RemotePath
cp -f .env.vps.prod .env.docker.prod
cp -f atina-platform/atina/.env.vps.prod atina-platform/atina/.env.docker.prod
cp -f apps/omnigroup-web/.env.vps.production apps/omnigroup-web/.env.production
"@
  $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
    -SshPassword $SshPassword -Command $envCopy -DryRun:$DryRun -Session $session

  # Caddy requires real domains in .env.docker.prod (missing → localhost → crash loop)
  $domainGuard = @"
cd $RemotePath
for kv in SITE_DOMAIN=$SiteDomain API_DOMAIN=$ApiDomain; do
  key=`${kv%%=*}; val=`${kv#*=}
  if grep -q "^`${key}=" .env.docker.prod 2>/dev/null; then
    sed -i "s/^`${key}=.*/`${key}=`${val}/" .env.docker.prod
  else
    echo "`${key}=`${val}" >> .env.docker.prod
  fi
done
"@
  $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
    -SshPassword $SshPassword -Command $domainGuard -DryRun:$DryRun -Session $session

  if ($SkipTls) {
    # Side-by-side with host nginx: publish web/api on free ports.
    # Public URLs must use VPS IP (domain may still point at old/dead host; nginx
    # will front omnigrouptech.com on :80 after DNS flip — until then use :8080/:3000).
    $softHost = $VpsHost.Trim()
    $portPatch = @"
cd $RemotePath
set_kv() {
  local file=`$1 key=`$2 val=`$3
  if [ -f "`$file" ] && grep -q "^`${key}=" "`$file" 2>/dev/null; then
    sed -i "s|^`${key}=.*|`${key}=`${val}|" "`$file"
  elif [ -f "`$file" ]; then
    echo "`${key}=`${val}" >> "`$file"
  fi
}
for f in .env.docker.prod atina-platform/atina/.env.docker.prod; do
  set_kv "`$f" WEB_PORT 8080
  set_kv "`$f" ATINA_PORT 3000
  set_kv "`$f" SITE_DOMAIN $SiteDomain
  set_kv "`$f" API_DOMAIN $ApiDomain
  set_kv "`$f" APP_URL "http://${softHost}:8080"
  set_kv "`$f" WEB_URL "http://${softHost}:8080"
  set_kv "`$f" PUBLIC_WEB_URL "http://${softHost}:8080"
  set_kv "`$f" ATINA_PUBLIC_URL "http://${softHost}:3000"
done
set_kv .env.docker.prod NEXT_PUBLIC_ATINA_API_BASE "http://${softHost}:3000"
set_kv .env.docker.prod NEXT_PUBLIC_SITE_URL "http://${softHost}:8080"
set_kv .env.docker.prod COOKIE_SECURE false
if [ -f apps/omnigroup-web/.env.production ]; then
  set_kv apps/omnigroup-web/.env.production NEXT_PUBLIC_ATINA_API_BASE "http://${softHost}:3000"
  set_kv apps/omnigroup-web/.env.production ATINA_API_BASE "http://atina-api:3000"
  set_kv apps/omnigroup-web/.env.production NEXT_PUBLIC_SITE_URL "http://${softHost}:8080"
  set_kv apps/omnigroup-web/.env.production COOKIE_SECURE false
fi
echo 'SkipTls port/URL patch applied (web:8080 api:3000 host=$softHost)'
"@
    $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
      -SshPassword $SshPassword -Command $portPatch -DryRun:$DryRun -Session $session
  }

  # tar extract strips +x on shell scripts — restore all scripts/*.sh
  $chmodCmd = @"
cd $RemotePath
if [ -d scripts ]; then
  sed -i 's/\r$//' scripts/*.sh 2>/dev/null || true
  chmod +x scripts/*.sh 2>/dev/null || true
fi
"@
  $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
    -SshPassword $SshPassword -Command $chmodCmd -DryRun:$DryRun -Session $session

  if ($SafeDeploy) {
    $deployCmd = @"
cd $RemotePath
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod build atina-api web
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod up -d --no-deps --force-recreate atina-api web
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod ps atina-api web postgres caddy
"@
  } else {
    $deployCmd = @"
cd $RemotePath
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod build atina-api web
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod run --rm --user root --no-deps atina-api sh -c "mkdir -p /var/omni/forge && chown -R atina:atina /var/omni/forge"
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod --profile setup run --rm migrate
"@
    if (-not $SkipSeed) {
      $deployCmd += @"

docker compose -f docker-compose.prod.yml --env-file .env.docker.prod --profile setup run --rm seed
"@
    }
    $deployCmd += @"

docker compose -f docker-compose.prod.yml --env-file .env.docker.prod up -d postgres redis atina-api web
"@
    if (-not $SkipTls) {
      $deployCmd += @"

docker compose -f docker-compose.prod.yml --env-file .env.docker.prod --profile tls up -d caddy
"@
    } else {
      $deployCmd += @"

echo 'SkipTls: not starting caddy (host already owns :80/:443)'
"@
    }
    $deployCmd += @"

docker compose -f docker-compose.prod.yml --env-file .env.docker.prod ps
"@
  }

  if ($SkipBuild) {
    $deployCmd = $deployCmd -replace 'docker compose -f docker-compose.prod.yml --env-file .env.docker.prod build atina-api web\r?\n', ''
  }
  $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
    -SshPassword $SshPassword -Command $deployCmd -TimeOutSeconds 7200 -DryRun:$DryRun -Session $session

  $warmSite = if ($SkipTls) { "http://$($VpsHost.Trim()):8080" } else { "https://$SiteDomain" }
  $warmApi = if ($SkipTls) { "http://$($VpsHost.Trim()):3000" } else { "https://$ApiDomain" }
  $opsCronCmd = @"
set -e
cd $RemotePath
sed -i 's/\r$//' scripts/vps-atina-pg-backup.sh scripts/vps-atina-restore-drill.sh scripts/keep-warm-prod.sh
chmod 700 scripts/vps-atina-pg-backup.sh scripts/vps-atina-restore-drill.sh scripts/keep-warm-prod.sh
mkdir -p backups/postgres /var/log
(crontab -l 2>/dev/null | grep -v 'vps-atina-pg-backup' | grep -v 'vps-atina-restore-drill' | grep -v 'keep-warm-prod' || true; \
  echo '15 3 * * * ROOT=$RemotePath bash $RemotePath/scripts/vps-atina-pg-backup.sh >> /var/log/omni-backup.log 2>&1'; \
  echo '15 4 * * 0 ROOT=$RemotePath bash $RemotePath/scripts/vps-atina-restore-drill.sh >> /var/log/omni-restore-drill.log 2>&1'; \
  echo '*/5 * * * * KEEP_WARM_SITE_URL=$warmSite KEEP_WARM_API_URL=$warmApi bash $RemotePath/scripts/keep-warm-prod.sh >> /var/log/keep-warm-prod.log 2>&1') | crontab -
crontab -l | grep -E 'vps-atina-pg-backup|vps-atina-restore-drill|keep-warm-prod'
"@
  $session = Invoke-VpsRemoteCommand -VpsHost $VpsHost -VpsUser $VpsUser -SshKey $SshKey `
    -SshPassword $SshPassword -Command $opsCronCmd -TimeOutSeconds 120 -DryRun:$DryRun -Session $session

  Write-Host ''
  Write-Host '=== VPS deploy zavrsen ===' -ForegroundColor Green
  Write-Host "  Web:  https://$SiteDomain"
  Write-Host "  API:  https://$ApiDomain/health"
  Write-Host '  Admin: admin@atina.io (lozinka u deploy.config.json - ne logujemo)' -ForegroundColor DarkGray
  Write-Host ''
  Write-Host 'Smoke (posle DNS propagacije, TTL 1800 = do ~30 min):' -ForegroundColor Cyan
  Write-Host "  .\scripts\staging-smoke-remote.ps1 -AtinaNodeBase https://$ApiDomain"
  Write-Host "  .\scripts\smoke-platform-full.ps1 -WebBase https://$SiteDomain -Password <admin-pass>"
} finally {
  Close-VpsSession -Session $session
}

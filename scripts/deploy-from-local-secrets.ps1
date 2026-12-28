#Requires -Version 5.1
<#
.SYNOPSIS
  VPS deploy koristeći deploy-secrets.local/deploy.config.json (gitignored).

.EXAMPLE
  .\scripts\deploy-from-local-secrets.ps1 -Bootstrap
  .\scripts\deploy-from-local-secrets.ps1 -SafeDeploy
  .\scripts\deploy-from-local-secrets.ps1 -DryRun
#>
param(
  [switch]$Bootstrap,
  [switch]$SkipBuild,
  [switch]$FreshWipe,
  [switch]$RotateSecrets,
  [switch]$SafeDeploy,
  [switch]$SkipSeed,
  [switch]$DryRun,
  [switch]$SkipTls,
  [switch]$SkipUpload,
  [string]$ConfigPath = ''
)

$ErrorActionPreference = 'Stop'
$scriptsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $scriptsDir
$secretsDir = Join-Path $repoRoot 'deploy-secrets.local'

if (-not $ConfigPath) {
  $ConfigPath = Join-Path $secretsDir 'deploy.config.json'
}

if (-not (Test-Path $ConfigPath)) {
  Write-Host "Nema $ConfigPath" -ForegroundColor Red
  Write-Host "Kopiraj deploy-secrets.local\deploy.config.template.json -> deploy.config.json i popuni." -ForegroundColor Yellow
  exit 1
}

$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json

function Require([string]$Name, [string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value)) {
    throw "deploy.config.json: obavezno polje '$Name' je prazno"
  }
}

Require 'vpsHost' $config.vpsHost
Require 'vpsUser' $config.vpsUser
Require 'siteDomain' $config.siteDomain

$siteDomain = $config.siteDomain.Trim()
$apiDomain = if ($config.apiDomain -and $config.apiDomain.Trim()) {
  $config.apiDomain.Trim()
} elseif ($siteDomain -match '^api\.') {
  $siteDomain
} else {
  "api.$siteDomain"
}

$phase = if ($config.phase) { $config.phase } else { 'v6' }
$prodMode = if ($config.prodMode -and $config.prodMode.Trim()) { $config.prodMode.Trim().ToLower() } else { 'lean' }
$sshKey = if ($config.sshKeyPath) { $config.sshKeyPath.Trim() } else { '' }
$sshPassword = if ($config.sshPassword) { $config.sshPassword } else { '' }
$remotePath = if ($config.remotePath) { $config.remotePath.Trim() } else { '/opt/omni-group' }

. (Join-Path $scriptsDir 'vps-remote.ps1')
. (Join-Path $scriptsDir 'prod-lean-profile.ps1')
. (Join-Path $scriptsDir 'prod-budget-profile.ps1')
. (Join-Path $scriptsDir 'prod-factory-phase.ps1')
. (Join-Path $scriptsDir 'deploy-config-env.ps1')
. (Join-Path $scriptsDir 'warm-lean-profile.ps1')

$monthlyBudgetEur = Resolve-MonthlyBudgetEur $config.monthlyBudgetEur
$factoryPhaseRaw = if ($config.factoryPhase) { $config.factoryPhase } else { 'M0' }
$factoryAuto = $false
if ($config.factoryPhaseAuto -eq $true) { $factoryAuto = $true }
if ("$($config.factoryPhase)".Trim().ToUpper() -eq 'AUTO') { $factoryAuto = $true; $factoryPhaseRaw = 'M6' }
$factoryPhase = Resolve-FactoryPhase $factoryPhaseRaw
if ($factoryPhase -eq 'AUTO') { $factoryPhase = 'M6'; $factoryAuto = $true }
if (($factoryPhase -eq 'M6' -or $factoryAuto) -and $prodMode -eq 'lean') {
  Write-Host 'M6/AUTO factory: auto-switch prodMode lean -> full (Stripe + premium modules when keys present)' -ForegroundColor Yellow
  $prodMode = 'full'
}

Write-Host '=== deploy-from-local-secrets ===' -ForegroundColor Cyan
Write-Host "  Config: $ConfigPath"
Write-Host "  Host:   $($config.vpsUser)@$($config.vpsHost)"
Write-Host "  Site:   https://$siteDomain"
Write-Host "  API:    https://$apiDomain"
Write-Host "  Mode:   $prodMode$(if (Test-IsLeanProdMode $prodMode) { ' (minimal spend)' } else { '' })"
Write-FactoryPhaseSummary $factoryPhase $monthlyBudgetEur
Write-BudgetPlanSummary $monthlyBudgetEur
if ($FreshWipe) { Write-Host '  Wipe:   FRESH WIPE (brise postojeci stack pre upload-a)' -ForegroundColor Yellow }
Write-Host ''

# P2 safety: never push Stripe LIVE without firma fields (Marko finish path).
# Soft coexist (SkipTls) may still carry sk_live_ in local config — allow code-only
# SafeDeploy without claiming GTM LIVE / filling firma.
$stripeSecretGate = if ($config.stripeSecretKey) { [string]$config.stripeSecretKey.Trim() } else { '' }
if ($stripeSecretGate.StartsWith('sk_live_')) {
  $firmaGates = @(
    @{ Name = 'companyLegalName'; Val = if ($config.companyLegalName) { [string]$config.companyLegalName.Trim() } else { '' } },
    @{ Name = 'companyTaxId'; Val = if ($config.companyTaxId) { [string]$config.companyTaxId.Trim() } else { '' } },
    @{ Name = 'companyAddress'; Val = if ($config.companyAddress) { [string]$config.companyAddress.Trim() } else { '' } }
  )
  $pub = if ($config.stripePublishableKey) { [string]$config.stripePublishableKey.Trim() } else { '' }
  $wh = if ($config.stripeWebhookSecret) { [string]$config.stripeWebhookSecret.Trim() } else { '' }
  $missing = @()
  foreach ($g in $firmaGates) {
    if ([string]::IsNullOrWhiteSpace($g.Val)) { $missing += $g.Name }
  }
  if (-not $pub.StartsWith('pk_live_')) { $missing += 'stripePublishableKey (pk_live_)' }
  if (-not $wh.StartsWith('whsec_')) { $missing += 'stripeWebhookSecret (whsec_)' }
  if ($missing.Count -gt 0) {
    if ($SkipTls -and $SafeDeploy) {
      Write-Host 'WARN: sk_live_ in config but P2 incomplete — SkipTls SafeDeploy continues (code only; GTM LIVE still blocked).' -ForegroundColor Yellow
      foreach ($m in $missing) { Write-Host "  - missing $m" -ForegroundColor Yellow }
    } else {
      Write-Host 'BLOCKED: sk_live_ set but P2 incomplete:' -ForegroundColor Red
      foreach ($m in $missing) { Write-Host "  - $m" -ForegroundColor Red }
      Write-Host 'Popuni firmu + LIVE keys, pa .\scripts\marko-p2-finish.ps1  (docs/MARKO-P2-FINISH.md)' -ForegroundColor Yellow
      exit 1
    }
  } else {
    Write-Host '  P2 gate: sk_live_ + firma + pk_live_ + whsec_ OK' -ForegroundColor Green
  }
}

if ($Bootstrap) {
  Write-Host '== VPS bootstrap (Docker + ufw) ==' -ForegroundColor Cyan
  $bootstrapScript = Join-Path $scriptsDir 'vps-bootstrap.sh'
  if (-not (Test-Path $bootstrapScript)) { throw 'vps-bootstrap.sh missing' }
  $bootstrapContent = Get-Content $bootstrapScript -Raw
  $bootSession = $null
  try {
    $bootSession = Invoke-VpsRemoteBashScript -VpsHost $config.vpsHost.Trim() `
      -VpsUser $config.vpsUser.Trim() -SshKey $sshKey -SshPassword $sshPassword `
      -ScriptContent $bootstrapContent -DryRun:$DryRun -Session $bootSession
  } finally {
    Close-VpsSession -Session $bootSession
  }
  Write-Host 'Bootstrap OK' -ForegroundColor Green
}

Write-Host '== prepare-vps-prod ==' -ForegroundColor Cyan
$prepArgs = @{
  SiteDomain        = $siteDomain
  ApiDomain         = $apiDomain
  Phase             = $phase
  ProdMode          = $prodMode
  FactoryPhase      = $factoryPhase
  MonthlyBudgetEur  = $monthlyBudgetEur
}
if ($DryRun) { $prepArgs.DryRun = $true }
if ($FreshWipe -or $RotateSecrets) { $prepArgs.RotateSecrets = $true }
& (Join-Path $scriptsDir 'prepare-vps-prod.ps1') @prepArgs
if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (-not $DryRun) {
  Invoke-DeployConfigProdPipeline -Config $config -RepoRoot $repoRoot -SiteDomain $siteDomain `
    -ApiDomain $apiDomain -Phase $phase -ProdMode $prodMode -FactoryPhase $factoryPhase `
    -MonthlyBudgetEur $monthlyBudgetEur
}

$deployArgs = @{
  VpsHost     = $config.vpsHost.Trim()
  SiteDomain  = $siteDomain
  VpsUser     = $config.vpsUser.Trim()
  ApiDomain   = $apiDomain
  RemotePath  = $remotePath
  SkipPrepare = $true
  # Same config as this wrapper — otherwise deploy-to-vps.ps1 reloads
  # deploy.config.json and can overwrite VpsHost (e.g. staging → old Contabo).
  ConfigPath  = $ConfigPath
}
if ($sshKey) { $deployArgs.SshKey = $sshKey }
if ($sshPassword) { $deployArgs.SshPassword = $sshPassword }
if ($SkipBuild) { $deployArgs.SkipBuild = $true }
if ($FreshWipe) { $deployArgs.FreshWipe = $true }
if ($SafeDeploy) { $deployArgs.SafeDeploy = $true }
if ($SkipSeed) { $deployArgs.SkipSeed = $true }
if ($SkipTls) { $deployArgs.SkipTls = $true }
if ($SkipUpload) { $deployArgs.SkipUpload = $true }
if ($DryRun) { $deployArgs.DryRun = $true }

& (Join-Path $scriptsDir 'deploy-to-vps.ps1') @deployArgs
if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($config.runPhaseBootAfterDeploy -eq $true -and -not $DryRun) {
  Write-Host '== phase-boot-deploy (remote) ==' -ForegroundColor Cyan
  Write-Host 'Napomena: pokreni lokalno posle DNS propagacije:' -ForegroundColor Yellow
  Write-Host "  `$env:ATINA_API_BASE='https://$apiDomain'; .\scripts\phase-boot-deploy.ps1" -ForegroundColor Yellow
}

Write-Host ''
Write-Host 'Deploy pipeline zavrsen.' -ForegroundColor Green
Write-Host "  Web:   https://$siteDomain"
Write-Host "  Admin: https://$siteDomain/admin"
Write-Host "  Login: https://$siteDomain/login"

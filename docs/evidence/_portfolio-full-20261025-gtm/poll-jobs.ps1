# Poll fulfillment jobs for portfolio queue — updates JOBS.md until terminal or 35 min
$ErrorActionPreference = 'Continue'
$OutDir = $PSScriptRoot
$queuePath = Join-Path $OutDir 'queue.json'
$jobsPath = Join-Path $OutDir 'JOBS.md'
$repoRoot = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $OutDir))
$cfg = Get-Content (Join-Path $repoRoot 'deploy-secrets.local\deploy.config.json') -Raw | ConvertFrom-Json
$api = 'https://api.omnigrouptech.com'.TrimEnd('/')
$email = [string]$cfg.adminEmail
$pass = [string]$cfg.adminPassword

function Get-Token {
  $loginBody = @{ email = $email; password = $pass } | ConvertTo-Json -Compress
  $login = Invoke-RestMethod -Uri "$api/api/v1/auth/login" -Method POST -ContentType 'application/json' -Body $loginBody -TimeoutSec 30
  $t = [string]$login.data.accessToken
  if (-not $t) { throw 'login failed' }
  return $t
}

function Is-Terminal([string]$st) {
  return ($st -eq 'completed' -or $st -eq 'failed')
}

function Write-JobsMd($rows, $meta) {
  $lines = New-Object System.Collections.Generic.List[string]
  [void]$lines.Add('# Portfolio fulfillment jobs')
  [void]$lines.Add('')
  [void]$lines.Add(("Updated: {0}" -f $meta.updatedAt))
  [void]$lines.Add(("Poll round: {0} | Elapsed: {1} min" -f $meta.round, [math]::Round($meta.elapsedMin, 1)))
  [void]$lines.Add('')
  [void]$lines.Add(('**Completed:** {0} | **Failed:** {1} | **Pending:** {2} | **Total:** {3}' -f $meta.completed, $meta.failed, $meta.pending, $meta.total))
  [void]$lines.Add('')
  [void]$lines.Add('Label | paymentId | status | artifactCount | note')
  [void]$lines.Add('------|-----------|--------|---------------|------')
  foreach ($r in $rows) {
    [void]$lines.Add(('{0} | {1} | {2} | {3} | {4}' -f $r.label, $r.paymentId, $r.status, $r.artifactCount, $r.note))
  }
  [System.IO.File]::WriteAllLines($jobsPath, $lines)
}

$deadline = (Get-Date).AddMinutes(35)
$start = Get-Date
$round = 0
$state = @{}

$queued = Get-Content $queuePath -Raw | ConvertFrom-Json
foreach ($q in @($queued | Where-Object { $_.status -eq 'confirmed' })) {
  $state[[string]$q.paymentId] = @{
    label = [string]$q.label
    paymentId = [string]$q.paymentId
    status = 'pending'
    artifactCount = 0
    note = 'awaiting first poll'
  }
}

while ((Get-Date) -lt $deadline) {
  $round++
  $token = $null
  try { $token = Get-Token } catch {
    Write-Host "login fail round $round : $($_.Exception.Message)"
    Start-Sleep -Seconds 30
    continue
  }
  $h = @{ Authorization = "Bearer $token" }

  foreach ($payId in @($state.Keys)) {
    $entry = $state[$payId]
    if (Is-Terminal $entry.status) { continue }
    try {
      $resp = Invoke-RestMethod -Uri "$api/api/v1/billing/fulfillment/jobs/$payId" -Headers $h -TimeoutSec 45
      $job = $resp.data
      if ($job) {
        $st = [string]$job.status
        if (-not $st) { $st = 'unknown' }
        $arts = @($job.artifacts)
        $entry.status = $st
        $entry.artifactCount = $arts.Count
        $entry.note = ''
        if ($st -eq 'partial') { $entry.note = 'partial (non-terminal per monitor)' }
      } else {
        $entry.note = 'empty data'
      }
    } catch {
      $msg = $_.Exception.Message
      if ($_.ErrorDetails.Message) { $msg = $_.ErrorDetails.Message }
      if ($msg -match '404') {
        $entry.status = 'pending'
        $entry.note = 'job not found yet'
      } else {
        $entry.note = "poll err: $msg"
      }
    }
  }

  $rows = @($state.Values | Sort-Object label)
  $completed = @($rows | Where-Object { $_.status -eq 'completed' }).Count
  $failed = @($rows | Where-Object { $_.status -eq 'failed' }).Count
  $pending = $rows.Count - $completed - $failed

  $elapsedMin = ((Get-Date) - $start).TotalMinutes
  Write-JobsMd $rows @{
    updatedAt = (Get-Date).ToString('o')
    round = $round
    elapsedMin = $elapsedMin
    completed = $completed
    failed = $failed
    pending = $pending
    total = $rows.Count
  }

  Write-Host ("round={0} completed={1} failed={2} pending={3}" -f $round, $completed, $failed, $pending)

  $allTerminal = $true
  foreach ($r in $rows) {
    if (-not (Is-Terminal $r.status)) { $allTerminal = $false; break }
  }
  if ($allTerminal) {
    Write-Host 'ALL_TERMINAL'
    break
  }
  Start-Sleep -Seconds 30
}

# final counts to stdout for caller
$rows = @($state.Values)
$c = @($rows | Where-Object { $_.status -eq 'completed' }).Count
$f = @($rows | Where-Object { $_.status -eq 'failed' }).Count
$p = $rows.Count - $c - $f
Write-Output "FINAL completed=$c failed=$f pending=$p"

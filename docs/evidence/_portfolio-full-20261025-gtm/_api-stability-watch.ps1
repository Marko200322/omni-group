$ErrorActionPreference = 'Continue'
$OutDir = 'C:\dev\omni group\docs\evidence\_portfolio-full-20261025-gtm'
$RunLog = Join-Path $OutDir 'run.log'
$Terminal = 'C:\Users\Marko Kosic\.cursor\projects\c-dev-omni-group\terminals\774779.txt'
$Summary = Join-Path $OutDir 'SUMMARY.json'
$MdOut = Join-Path $OutDir 'API-STABILITY.md'
$HealthUrl = 'https://api.omnigrouptech.com/health'
$IntervalSec = 120
$MaxMinutes = 25
$Started = Get-Date
$Deadline = $Started.AddMinutes($MaxMinutes)
$checks = [System.Collections.Generic.List[object]]::new()
$logHits = [System.Collections.Generic.List[string]]::new()
$seenHitKeys = @{}

function Scan-Sources {
    param([string]$Label)
    $patterns = @('RATE_LIMIT', '429', '5\d{2}', 'timeout', 'Timeout', 'FAIL', 'error', 'Error')
    $files = @($RunLog, $Terminal) | Where-Object { Test-Path $_ }
    foreach ($f in $files) {
        $content = Get-Content -LiteralPath $f -Raw -ErrorAction SilentlyContinue
        if (-not $content) { continue }
        foreach ($pat in $patterns) {
            if ($content -match $pat) {
                $lines = Select-String -LiteralPath $f -Pattern $pat -AllMatches -ErrorAction SilentlyContinue
                foreach ($m in $lines) {
                    $key = "$f|$($m.LineNumber)|$($m.Line.Trim())"
                    if (-not $seenHitKeys.ContainsKey($key)) {
                        $seenHitKeys[$key] = $true
                        $logHits.Add("[$Label] $f`:$($m.LineNumber): $($m.Line.Trim())")
                    }
                }
            }
        }
    }
}

function Get-HealthSnapshot {
    $ts = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    try {
        $r = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 25 -Method Get
        return [pscustomobject]@{
            tsUtc = $ts
            ok = $true
            http = 200
            status = $r.status
            db = $r.db
            redis = $r.redis
            uptime = $r.uptime
            error = $null
        }
    } catch {
        $msg = $_.Exception.Message
        if ($_.Exception.Response) {
            try { $msg = "HTTP $([int]$_.Exception.Response.StatusCode) $msg" } catch {}
        }
        return [pscustomobject]@{
            tsUtc = $ts
            ok = $false
            http = $null
            status = $null
            db = $null
            redis = $null
            uptime = $null
            error = $msg
        }
    }
}

$reason = 'deadline'
while ((Get-Date) -lt $Deadline) {
    Scan-Sources -Label (Get-Date -Format 'HH:mm:ss')
    $snap = Get-HealthSnapshot
    $checks.Add($snap) | Out-Null
    if (Test-Path -LiteralPath $Summary) {
        $reason = 'SUMMARY.json'
        break
    }
    $remaining = ($Deadline - (Get-Date)).TotalSeconds
    if ($remaining -lt $IntervalSec) { break }
    Start-Sleep -Seconds $IntervalSec
}

Scan-Sources -Label 'final'

$rateLimit = $logHits | Where-Object { $_ -match 'RATE_LIMIT|429' }
$flaps = @()
$prevOk = $null
foreach ($c in $checks) {
    $curOk = $c.ok -and $c.status -eq 'ok' -and $c.db -eq 'up' -and $c.redis -eq 'up'
    if ($null -ne $prevOk -and $curOk -ne $prevOk) {
        $flaps.Add("$($c.tsUtc): ok=$curOk (was $prevOk)")
    }
    $prevOk = $curOk
}
$failChecks = @($checks | Where-Object { -not $_.ok -or $_.status -ne 'ok' -or $_.db -ne 'up' -or $_.redis -ne 'up' })

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('# API stability watch - portfolio-23 GTM')
[void]$sb.AppendLine("")
[void]$sb.AppendLine("- **Started (local):** $($Started.ToString('yyyy-MM-dd HH:mm:ss'))")
[void]$sb.AppendLine("- **Ended (local):** $((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))")
[void]$sb.AppendLine("- **Stop reason:** $reason")
[void]$sb.AppendLine("- **Health URL:** $HealthUrl")
[void]$sb.AppendLine("- **Interval:** ${IntervalSec}s (~$MaxMinutes min max)")
[void]$sb.AppendLine("- **Checks:** $($checks.Count)")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Health probes")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("| UTC | OK | status | db | redis | uptime | notes |")
[void]$sb.AppendLine("|-----|----|--------|----|-------|--------|-------|")
foreach ($c in $checks) {
    $ok = if ($c.ok -and $c.status -eq 'ok') { 'yes' } else { '**no**' }
    $notes = if ($c.error) { $c.error } else { '' }
    [void]$sb.AppendLine("| $($c.tsUtc) | $ok | $($c.status) | $($c.db) | $($c.redis) | $($c.uptime) | $notes |")
}
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Log scan (RATE_LIMIT / 5xx / timeout / FAIL)")
[void]$sb.AppendLine("")
if ($logHits.Count -eq 0) {
    [void]$sb.AppendLine("_No matching lines in run.log or terminal 774779._")
} else {
    foreach ($h in $logHits) { [void]$sb.AppendLine("- $h") }
}
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Summary")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("- **Rate-limit events:** $(if ($rateLimit.Count) { $rateLimit.Count } else { 0 })")
if ($rateLimit.Count) {
    foreach ($r in $rateLimit) { [void]$sb.AppendLine("  - $r") }
}
[void]$sb.AppendLine("- **Health flaps (ok/up transitions):** $(if ($flaps.Count) { $flaps.Count } else { 0 })")
if ($flaps.Count) {
    foreach ($f in $flaps) { [void]$sb.AppendLine("  - $f") }
}
[void]$sb.AppendLine("- **Unhealthy probes:** $($failChecks.Count)")
if ($failChecks.Count) {
    foreach ($f in $failChecks) { [void]$sb.AppendLine("  - $($f.tsUtc): $($f.error)") }
}
$allGreen = ($failChecks.Count -eq 0) -and ($flaps.Count -eq 0) -and ($rateLimit.Count -eq 0)
[void]$sb.AppendLine("- **Final note:** $(if ($allGreen) { 'API remained stable; no rate limits or health flaps during watch.' } else { 'See rows above — review rate limits, failed probes, or log hits.' })")

Set-Content -LiteralPath $MdOut -Value $sb.ToString() -Encoding utf8

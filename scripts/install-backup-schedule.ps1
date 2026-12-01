<#
.SYNOPSIS
  Idempotently register or remove a recurring (default every 3 days) Windows Scheduled Task for cc-haha-skin production cold backups.

.DESCRIPTION
  Registers the per-user Scheduled Task `cc-haha-skin-prod-backup` to run:
    node "<repo>\scripts\backup-prod.mjs" --keep <Keep>
  with NODE_USE_ENV_PROXY=1, appending UTC-timestamped output to dist/backups/prod/schedule.log.
  Never prints secrets and never modifies unrelated Scheduled Tasks.

.EXAMPLE
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\install-backup-schedule.ps1 -DryRun

.EXAMPLE
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\install-backup-schedule.ps1 -Time "03:30" -IntervalDays 3 -Keep 10

.EXAMPLE
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\install-backup-schedule.ps1 -Remove
#>
[CmdletBinding()]
param(
  [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')]
  [string]$Time = '03:30',

  [ValidateRange(1, 365)]
  [int]$IntervalDays = 3,

  [ValidateRange(0, 3650)]
  [int]$Keep = 10,

  [switch]$DryRun,
  [switch]$Remove
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Locked task name so this script can never overwrite unrelated Windows Scheduled Tasks.
$TaskName = 'cc-haha-skin-prod-backup'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$BackupScript = Join-Path $RepoRoot 'scripts\backup-prod.mjs'
$BackupOutDir = Join-Path $RepoRoot 'dist\backups\prod'
$LogFile = Join-Path $BackupOutDir 'schedule.log'

function Get-ExistingBackupTask {
  try {
    return Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  } catch {
    return $null
  }
}

$existing = Get-ExistingBackupTask

if ($Remove) {
  if ($DryRun) {
    Write-Output "[dry-run] Action: Unregister Windows Scheduled Task '$TaskName'"
    Write-Output ("[dry-run] Currently registered: " + [bool]($null -ne $existing))
    exit 0
  }
  if ($null -eq $existing) {
    Write-Output "Scheduled Task '$TaskName' is not registered; nothing to remove."
    exit 0
  }
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Output "Removed Scheduled Task '$TaskName'."
  exit 0
}

if (-not (Test-Path -LiteralPath $BackupScript -PathType Leaf)) {
  throw "Backup script not found at '$BackupScript'."
}

$nodeCmd = Get-Command node -ErrorAction Stop
$NodeExe = $nodeCmd.Source
if ($NodeExe -match '["`$]') {
  throw "Refusing unexpected characters in Node.js executable path."
}

$nodeEsc = $NodeExe.Replace("'", "''")
$runnerLines = @(
  "`$env:NODE_USE_ENV_PROXY = '1'"
  "`$dir = 'dist\backups\prod'"
  "New-Item -ItemType Directory -Force -Path `$dir | Out-Null"
  "`$log = Join-Path `$dir 'schedule.log'"
  "`$ts = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')"
  "Add-Content -Path `$log -Encoding UTF8 -Value ('=== [' + `$ts + '] backup-prod start (--keep $Keep) ===')"
  "& '$nodeEsc' 'scripts\backup-prod.mjs' --keep $Keep 2>&1 | ForEach-Object { `$t = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); Add-Content -Path `$log -Encoding UTF8 -Value ('[' + `$t + '] ' + `$_.ToString()) }"
  "`$rc = `$LASTEXITCODE"
  "`$te = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')"
  "Add-Content -Path `$log -Encoding UTF8 -Value ('=== [' + `$te + '] backup-prod exit=' + `$rc + ' ===')"
  "exit `$rc"
)
$runnerScript = $runnerLines -join '; '
$actionArgs = "-NoProfile -NonInteractive -WindowStyle Hidden -Command `"$runnerScript`""

if ($DryRun) {
  Write-Output "[dry-run] Action: Register (create or update) Windows Scheduled Task '$TaskName'"
  Write-Output ("[dry-run] Currently registered: " + [bool]($null -ne $existing))
  Write-Output "[dry-run] Schedule: Every $IntervalDays day(s) at $Time (local time)"
  Write-Output "[dry-run] Retention: --keep $Keep (0 = keep all)"
  Write-Output "[dry-run] WorkingDirectory: $RepoRoot"
  Write-Output "[dry-run] Command: NODE_USE_ENV_PROXY=1 `"$NodeExe`" `"$BackupScript`" --keep $Keep"
  Write-Output "[dry-run] LogFile: $LogFile"
  Write-Output "[dry-run] No changes made to Windows Task Scheduler."
  exit 0
}

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArgs -WorkingDirectory $RepoRoot
$trigger = New-ScheduledTaskTrigger -Daily -DaysInterval $IntervalDays -At $Time
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal `
  -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) `
  -LogonType Interactive `
  -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description "Every-$IntervalDays-day cold backup of production cc-haha-skin Cloudflare D1 & R2" `
  -Force | Out-Null

Write-Output "Registered Scheduled Task '$TaskName' (every $IntervalDays day(s) at $Time, --keep $Keep)."
Write-Output "Logs will be appended to: $LogFile"

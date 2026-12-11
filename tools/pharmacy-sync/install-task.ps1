<#
.SYNOPSIS
  Register (or remove) the EduVault pharmacy sync agent as a Windows task.

.DESCRIPTION
  Runs agent.bat at every logon, in the folder this script lives in, so the
  counter PC pushes Marg/Vyapar stock without anyone remembering to start it.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File install-task.ps1
  powershell -ExecutionPolicy Bypass -File install-task.ps1 -Remove
#>
param(
  [string]$TaskName = "EduVault Pharmacy Sync",
  [switch]$Remove
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$bat = Join-Path $here "agent.bat"
$agent = Join-Path $here "agent.py"
$config = Join-Path $here "agent.json"

if ($Remove) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Removed scheduled task '$TaskName'."
  } else {
    Write-Host "No scheduled task named '$TaskName'."
  }
  return
}

if (-not (Test-Path $agent)) { throw "agent.py not found next to this script." }
if (-not (Test-Path $bat)) { throw "agent.bat not found next to this script." }
if (-not (Test-Path $config)) {
  Write-Host "Create agent.json first:" -ForegroundColor Yellow
  Write-Host "  copy agent.example.json agent.json"
  Write-Host "  notepad agent.json      # paste the sync key from Dashboard -> Stock Sync"
  throw "agent.json is missing."
}

$action = New-ScheduledTaskAction -Execute $bat -WorkingDirectory $here
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) `
  -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Description "Pushes the Marg/Vyapar closing-stock export to EduVault." -Force | Out-Null

Write-Host "Registered '$TaskName'. It starts at every logon."
Write-Host "Start it now with:  Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "Check the result:   Get-Content '$here\sync-agent.log' -Tail 20"
Write-Host "Test once by hand:  .\agent.bat --check"

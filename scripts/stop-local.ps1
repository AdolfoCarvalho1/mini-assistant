param(
  [switch]$FromWeb
)

$ErrorActionPreference = 'SilentlyContinue'

function Test-Port($port) {
  try {
    $result = Test-NetConnection 127.0.0.1 -Port $port -WarningAction SilentlyContinue
    return [bool]$result.TcpTestSucceeded
  } catch {
    return $false
  }
}

function Get-ListeningPid($port) {
  $line = netstat -ano | Select-String "127.0.0.1:$port" | Select-String 'LISTENING' | Select-Object -First 1
  if (-not $line) {
    return $null
  }

  $parts = ($line.ToString() -replace '\s+', ' ').Trim().Split(' ')
  if ($parts.Length -lt 5) {
    return $null
  }

  return [int]$parts[-1]
}

function Test-ProcessAlive($targetPid) {
  if (-not $targetPid) {
    return $false
  }

  return $null -ne (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)
}

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$runtimePath = Join-Path $root 'data\runtime.json'
$runtime = $null
if (Test-Path $runtimePath) {
  $runtime = Get-Content -Raw -Path $runtimePath | ConvertFrom-Json
}

if ($FromWeb) {
  Start-Sleep -Seconds 1
}

$candidatePids = @()
if ($runtime -and $runtime.serverPid) {
  $candidatePids += [int]$runtime.serverPid
}
if ($runtime -and $runtime.appPid) {
  $candidatePids += [int]$runtime.appPid
}
if ($runtime -and $runtime.pythonPid) {
  $candidatePids += [int]$runtime.pythonPid
}

$listenerPid = Get-ListeningPid 3217
if ($listenerPid) {
  $candidatePids += [int]$listenerPid
}
$pythonListenerPid = Get-ListeningPid 8000
if ($pythonListenerPid) {
  $candidatePids += [int]$pythonListenerPid
}

$candidatePids = $candidatePids | Select-Object -Unique
foreach ($targetPid in $candidatePids) {
  if (Test-ProcessAlive $targetPid) {
    taskkill /PID $targetPid /T /F | Out-Null
  }
}

if ($runtime -and $runtime.startedOllamaByScript -and $runtime.ollamaPid -and (Test-ProcessAlive ([int]$runtime.ollamaPid))) {
  taskkill /PID ([int]$runtime.ollamaPid) /T /F | Out-Null
}

$deadline = (Get-Date).AddSeconds(12)
while ((Get-Date) -lt $deadline) {
  if (-not (Test-Port 3217) -and -not (Test-Port 8000)) {
    break
  }
  Start-Sleep -Milliseconds 500
}

$closed = -not (Test-Port 3217)

if ($closed -and (Test-Path $runtimePath)) {
  Remove-Item $runtimePath -Force
}

if (-not $FromWeb) {
  if ($closed) {
    Write-Host 'Atelier encerrado por completo.'
  } else {
    Write-Host 'O app ainda parece ocupar a porta 3217.'
  }
}

param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

function Test-Port($port) {
  try {
    $result = Test-NetConnection 127.0.0.1 -Port $port -WarningAction SilentlyContinue
    return [bool]$result.TcpTestSucceeded
  } catch {
    return $false
  }
}

function Wait-Port($port, $seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Port $port) {
      return $true
    }
    Start-Sleep -Milliseconds 700
  }
  return $false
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

function Test-NeedsBuild($rootPath) {
  $buildIdPath = Join-Path $rootPath '.next\BUILD_ID'
  if (-not (Test-Path $buildIdPath)) {
    return $true
  }

  $buildTime = (Get-Item $buildIdPath).LastWriteTimeUtc
  $watchTargets = @(
    (Join-Path $rootPath 'src'),
    (Join-Path $rootPath 'knowledge'),
    (Join-Path $rootPath 'package.json'),
    (Join-Path $rootPath 'next.config.ts')
  )

  foreach ($target in $watchTargets) {
    if (-not (Test-Path $target)) {
      continue
    }

    if ((Get-Item $target).PSIsContainer) {
      $newer = Get-ChildItem -Path $target -Recurse -File | Where-Object { $_.LastWriteTimeUtc -gt $buildTime } | Select-Object -First 1
      if ($newer) {
        return $true
      }
    } elseif ((Get-Item $target).LastWriteTimeUtc -gt $buildTime) {
      return $true
    }
  }

  return $false
}

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$envLocal = Join-Path $root '.env.local'
$envExample = Join-Path $root '.env.example'
$runtimePath = Join-Path $root 'data\runtime.json'
$stdoutLog = Join-Path $root 'data\runtime.stdout.log'
$stderrLog = Join-Path $root 'data\runtime.stderr.log'
$ollamaExe = 'C:\Users\adolf\AppData\Local\Programs\Ollama\ollama.exe'
$npmCmd = 'C:\Program Files\nodejs\npm.cmd'
$pythonEngineRoot = Join-Path $root 'python-engine'
$pythonExe = Join-Path $pythonEngineRoot 'venv\Scripts\python.exe'
$pythonStdoutLog = Join-Path $root 'data\python.stdout.log'
$pythonStderrLog = Join-Path $root 'data\python.stderr.log'

if (Test-Port 3217) {
  Write-Host 'O app ja esta aberto.'
  if (-not $NoBrowser) {
    Start-Process 'http://127.0.0.1:3217/atelier'
  }
  exit 0
}

if (-not (Test-Path $envLocal) -and (Test-Path $envExample)) {
  Copy-Item $envExample $envLocal
}

if (-not (Test-Path (Join-Path $root 'node_modules'))) {
  npm install
}

if (Test-NeedsBuild $root) {
  npm run build
}

$startedOllamaByScript = $false
$ollamaPid = $null
if (-not (Test-Port 11434) -and (Test-Path $ollamaExe)) {
  # Inicia o Ollama em modo 'serve' e totalmente oculto para nao incomodar o usuario
  $ollamaProcess = Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden -PassThru
  $startedOllamaByScript = $true
  $ollamaPid = $ollamaProcess.Id
  [void](Wait-Port 11434 6)
}

Remove-Item $pythonStdoutLog, $pythonStderrLog -Force -ErrorAction SilentlyContinue
$pythonProcess = Start-Process -FilePath $pythonExe -ArgumentList 'main.py' -WorkingDirectory $pythonEngineRoot -WindowStyle Hidden -RedirectStandardOutput $pythonStdoutLog -RedirectStandardError $pythonStderrLog -PassThru
if (-not (Wait-Port 8000 10)) {
  Stop-Process -Id $pythonProcess.Id -Force -ErrorAction SilentlyContinue
  Write-Host 'Falha ao subir o motor Python.'
  throw 'O motor Python nao abriu a porta 8000 a tempo.'
}
$pythonPid = $pythonProcess.Id

Remove-Item $stdoutLog, $stderrLog -Force -ErrorAction SilentlyContinue
$appProcess = Start-Process -FilePath $npmCmd -ArgumentList 'run', 'start' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog -PassThru
if (-not (Wait-Port 3217 20)) {
  Stop-Process -Id $appProcess.Id -Force -ErrorAction SilentlyContinue
  Write-Host 'Falha ao subir o servidor. Ultimas linhas do log:'
  if (Test-Path $stderrLog) { Get-Content -Path $stderrLog -Tail 20 }
  if (Test-Path $stdoutLog) { Get-Content -Path $stdoutLog -Tail 20 }
  throw 'O servidor local nao abriu a porta 3217 a tempo.'
}

$serverPid = Get-ListeningPid 3217

$runtime = [ordered]@{
  appPid = $appProcess.Id
  serverPid = $serverPid
  pythonPid = $pythonPid
  appPort = 3217
  appUrl = 'http://127.0.0.1:3217/atelier'
  startedAt = (Get-Date).ToString('o')
  startedOllamaByScript = $startedOllamaByScript
  ollamaPid = $ollamaPid
  stdoutLog = $stdoutLog
  stderrLog = $stderrLog
}

$runtime | ConvertTo-Json | Set-Content -Path $runtimePath
if (-not $NoBrowser) {
  Start-Process 'http://127.0.0.1:3217/atelier'
}
Write-Host 'Atelier aberto em http://127.0.0.1:3217/atelier'

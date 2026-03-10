$ErrorActionPreference = 'Stop'

function Write-Status($label, $value) {
  Write-Host ("[{0}] {1}" -f $label, $value)
}

function Test-Port($port) {
  try {
    $result = Test-NetConnection 127.0.0.1 -Port $port -WarningAction SilentlyContinue
    return [bool]$result.TcpTestSucceeded
  } catch {
    return $false
  }
}

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$runtimePath = Join-Path $root 'data\runtime.json'

Write-Status 'Node' (node -v)
Write-Status 'NPM' (npm -v)

if (Test-Path (Join-Path $root '.env.local')) {
  Write-Status 'ENV' '.env.local pronto'
} elseif (Test-Path (Join-Path $root '.env.example')) {
  Write-Status 'ENV' 'Falta .env.local (sera criado automaticamente no start)'
} else {
  Write-Status 'ENV' 'Sem .env.example para copiar'
}

if (Test-Path (Join-Path $root 'node_modules')) {
  Write-Status 'Deps' 'node_modules presente'
} else {
  Write-Status 'Deps' 'Dependencias ainda nao instaladas'
}

if (Test-Port 11434) {
  Write-Status 'Ollama' 'respondendo em 127.0.0.1:11434'
} else {
  Write-Status 'Ollama' 'nao respondeu em 127.0.0.1:11434'
}

if (Test-Port 3217) {
  Write-Status 'App' 'rodando em http://127.0.0.1:3217/atelier'
} else {
  Write-Status 'App' 'parado'
}

if (Test-Path $runtimePath) {
  $runtime = Get-Content -Raw -Path $runtimePath | ConvertFrom-Json
  Write-Status 'Runtime' ("PID app: {0}" -f $runtime.appPid)
  if ($runtime.ollamaPid) {
    Write-Status 'Runtime' ("PID ollama: {0}" -f $runtime.ollamaPid)
  }
}

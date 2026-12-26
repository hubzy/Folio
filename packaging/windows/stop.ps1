$ErrorActionPreference = 'SilentlyContinue'
$StateFile = Join-Path $env:LOCALAPPDATA 'Folio\service.json'
if (-not (Test-Path $StateFile)) { exit 0 }
try {
  $State = Get-Content -Raw $StateFile | ConvertFrom-Json
  $ExpectedRoot = [System.IO.Path]::GetFullPath([string]$State.appRoot).TrimEnd('\')
  $Process = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$State.pid)"
  if ($Process -and $Process.CommandLine -and $Process.CommandLine.Contains($ExpectedRoot)) {
    Stop-Process -Id ([int]$State.pid) -Force
  }
  Remove-Item $StateFile -Force
} catch { }

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppRoot = Join-Path $Root 'app'
$Node = Join-Path $Root 'runtime\node.exe'
$StateDir = Join-Path $env:LOCALAPPDATA 'Folio'
$StateFile = Join-Path $StateDir 'service.json'
$LogFile = Join-Path $StateDir 'server.log'

New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
if (-not (Test-Path $Node) -or -not (Test-Path (Join-Path $AppRoot 'server.mjs'))) {
  Add-Content -Path $LogFile -Value "$(Get-Date -Format o) Missing bundled app runtime."
  exit 1
}

function Test-FolioService([int]$Port) {
  try {
    $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 1
    return $response.app -eq 'folio-workbench'
  } catch { return $false }
}

$Port = 0
if (Test-Path $StateFile) {
  try {
    $State = Get-Content -Raw $StateFile | ConvertFrom-Json
    if ($State.port -and (Test-FolioService ([int]$State.port))) { $Port = [int]$State.port }
  } catch { }
}

if ($Port -eq 0) {
  $Listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
  $Listener.Start()
  $Port = ([System.Net.IPEndPoint]$Listener.LocalEndpoint).Port
  $Listener.Stop()
  $Stdout = Join-Path $StateDir 'server.out.log'
  $Stderr = Join-Path $StateDir 'server.err.log'
  $Process = Start-Process -FilePath $Node -ArgumentList @((Join-Path $AppRoot 'server.mjs'), '--port', "$Port", '--host', '127.0.0.1') -WorkingDirectory $AppRoot -WindowStyle Hidden -RedirectStandardOutput $Stdout -RedirectStandardError $Stderr -PassThru
  $Ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    if (Test-FolioService $Port) { $Ready = $true; break }
    if ($Process.HasExited) { break }
    Start-Sleep -Milliseconds 250
  }
  if (-not $Ready) {
    Add-Content -Path $LogFile -Value "$(Get-Date -Format o) Product Workbench failed to start. Check $Stderr"
    exit 1
  }
  @{ port = $Port; pid = $Process.Id; appRoot = $AppRoot } | ConvertTo-Json | Set-Content -Encoding UTF8 $StateFile
}

# 有 WebView2 宿主（host\FolioHost.exe）时由宿主开内嵌窗口，这里不再弹浏览器；
# 宿主不存在（旧安装包/未编译）时保持旧行为：直接开默认浏览器。
$HostExe = Join-Path $Root 'host\FolioHost.exe'
if (-not (Test-Path $HostExe)) {
  Start-Process "http://127.0.0.1:$Port/"
}

param(
  [string]$NodeVersion = '26.15.0',
  [string]$InnoSetupCompiler = ''
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Stage = Join-Path $Root 'build\windows-stage'
$AppRoot = Join-Path $Stage 'app'
$Runtime = Join-Path $Stage 'runtime'
$DownloadDir = Join-Path $Root 'build\node-windows'

if (-not (Test-Path (Join-Path $Root 'web\dist\index.html'))) {
  throw 'Missing web/dist. Run npm run build first.'
}
Remove-Item $Stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $AppRoot, $Runtime, $DownloadDir | Out-Null
Copy-Item (Join-Path $Root 'server.mjs') $AppRoot
Copy-Item (Join-Path $Root 'package.json') $AppRoot
foreach ($Directory in @('server', 'assets', 'skills')) {
  Copy-Item (Join-Path $Root $Directory) $AppRoot -Recurse
}
New-Item -ItemType Directory -Force -Path (Join-Path $AppRoot 'web') | Out-Null
Copy-Item (Join-Path $Root 'web\dist') (Join-Path $AppRoot 'web') -Recurse
Copy-Item (Join-Path $Root 'assets\branding\folio.ico') (Join-Path $AppRoot 'assets\branding\folio.ico') -Force
Copy-Item (Join-Path $Root 'packaging\windows\launch.vbs') $Stage
Copy-Item (Join-Path $Root 'packaging\windows\launch.ps1') $Stage
Copy-Item (Join-Path $Root 'packaging\windows\stop.ps1') $Stage

# WebView2 桌面宿主（可选）：有 dotnet SDK 时编译 FolioHost.exe 打进安装包，
# 安装后快捷方式直接开内嵌窗口；没有则保持「启动服务 + 默认浏览器」的旧行为。
$HostSrc = Join-Path $Root 'packaging\windows'
$HostOut = Join-Path $Stage 'host'
$Dotnet = Get-Command 'dotnet' -ErrorAction SilentlyContinue
if ($Dotnet) {
  New-Item -ItemType Directory -Force -Path $HostOut | Out-Null
  & $Dotnet publish (Join-Path $HostSrc 'FolioHost.csproj') -c Release -r win-x64 --self-contained false -o $HostOut
  if ($LASTEXITCODE -ne 0) { throw 'FolioHost build failed' }
} 

$ZipName = "node-v$NodeVersion-win-x64.zip"
$ZipPath = Join-Path $DownloadDir $ZipName
$BaseUrl = "https://nodejs.org/dist/v$NodeVersion"
Invoke-WebRequest "$BaseUrl/$ZipName" -OutFile $ZipPath
$HashFile = Join-Path $DownloadDir 'SHASUMS256.txt'
Invoke-WebRequest "$BaseUrl/SHASUMS256.txt" -OutFile $HashFile
$ExpectedLine = Get-Content $HashFile | Where-Object { $_ -match " $([regex]::Escape($ZipName))$" } | Select-Object -First 1
if (-not $ExpectedLine) { throw "Node release checksum entry not found for $ZipName" }
$ExpectedHash = ($ExpectedLine -split '\s+')[0].ToLowerInvariant()
$ActualHash = (Get-FileHash $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($ExpectedHash -ne $ActualHash) { throw 'Node runtime archive checksum did not match the official checksum file.' }

$Extract = Join-Path $DownloadDir "node-v$NodeVersion-win-x64"
Remove-Item $Extract -Recurse -Force -ErrorAction SilentlyContinue
Expand-Archive -Path $ZipPath -DestinationPath $DownloadDir -Force
$NodeFolder = Join-Path $Extract "node-v$NodeVersion-win-x64"
Copy-Item (Join-Path $NodeFolder 'node.exe') (Join-Path $Runtime 'node.exe')
Copy-Item (Join-Path $NodeFolder 'LICENSE') (Join-Path $Runtime 'Node-LICENSE.txt')

$Output = Join-Path $Root 'build\release'
New-Item -ItemType Directory -Force -Path $Output | Out-Null
if (-not $InnoSetupCompiler) {
  $Command = Get-Command 'ISCC.exe' -ErrorAction SilentlyContinue
  if ($Command) { $InnoSetupCompiler = $Command.Source }
}
if ($InnoSetupCompiler) {
  & $InnoSetupCompiler (Join-Path $Root 'packaging\windows\FolioSetup.iss')
  if ($LASTEXITCODE -ne 0) { throw "Inno Setup returned $LASTEXITCODE" }
  Write-Host "Created $Output\FolioSetup.exe"
} else {
  Write-Host "Windows staging package created at $Stage. Install Inno Setup 6 and run packaging\windows\FolioSetup.iss to create the installer."
}

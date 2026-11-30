# One-command development setup for a new Windows x64 PC (or to repair this one).
# Idempotent: anything already present and hash-verified is reused.
# Works with Windows PowerShell 5.1 and PowerShell 7. Never launches a UI.
#
#   powershell -ExecutionPolicy Bypass -File tools\Bootstrap-NewMachine.ps1
#   powershell -ExecutionPolicy Bypass -File tools\Bootstrap-NewMachine.ps1 -CacheRoot D:\Lumi-DevCache -Verify
#
# Steps: official Node 24.22.0 + Electron 45.4.1 (SHA-256 checked against official
# SHASUMS and build/development-runtime-lock.json) -> VC++ runtime check -> pnpm 11.25.0
# -> tools/Setup-DevCache.ps1 (three frozen lockfiles) -> optional scripts/verify.mjs.
[CmdletBinding()]
param(
  [string]$CacheRoot,
  [string]$Registry = 'https://registry.npmmirror.com/',
  [switch]$Verify
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if (!$CacheRoot) { $CacheRoot = (Split-Path -Qualifier $project) + '\Lumi-DevCache' }
$cache = [IO.Path]::GetFullPath($CacheRoot).TrimEnd('\', '/')
if ($cache.StartsWith($project, [StringComparison]::OrdinalIgnoreCase)) { throw 'CacheRoot must be outside the repository.' }
Write-Host "Repository: $project"
Write-Host "Cache:      $cache"

$NodeVersion = '24.22.0'
$NodeZip = "node-v$NodeVersion-win-x64.zip"
$NodeBase = "https://nodejs.org/dist/v$NodeVersion"
$ElectronVersion = '45.4.1'
$ElectronZip = "electron-v$ElectronVersion-win32-x64.zip"
$ElectronUrl = "https://github.com/electron/electron/releases/download/v$ElectronVersion/$ElectronZip"
$ElectronZipSha = '2BA6223AFA9121F42831FEFE92C434334907540165294FC56697449D12E7CFE9'
$PnpmVersion = '11.25.0'

$lock = Get-Content -Raw -LiteralPath (Join-Path $project 'build\development-runtime-lock.json') | ConvertFrom-Json
$nodeExeSha = ($lock.components | Where-Object id -eq 'private-node').sha256
$electronExeSha = ($lock.components | Where-Object id -eq 'electron-executable').sha256

function Get-Sha($File) { (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToUpperInvariant() }
function Save-Url($Url, $File) {
  if (Test-Path -LiteralPath $File) { return }
  Write-Host "Downloading $Url"
  $partial = "$File.part"
  $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
  $ok = $false
  if (Test-Path $curl) {
    & $curl -L --fail --retry 5 --retry-delay 3 -C - --ssl-no-revoke -o $partial $Url
    $ok = ($LASTEXITCODE -eq 0)
  }
  if (!$ok) {
    Write-Host 'curl failed, retrying with Invoke-WebRequest'
    Invoke-WebRequest -Uri $Url -OutFile $partial -UseBasicParsing
  }
  Move-Item -LiteralPath $partial -Destination $File -Force
}

$downloads = Join-Path $cache 'downloads'
$runtimes = Join-Path $cache 'runtimes'
New-Item -ItemType Directory -Force -Path $downloads, $runtimes | Out-Null

# --- If this repository was copied from another PC, drop links to the old cache.
$settings = Join-Path $project '.local\dev-paths.json'
if (Test-Path -LiteralPath $settings) {
  $prior = Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json
  if ($prior.cacheRoot -ne $cache) {
    Write-Host "Replacing old cache link ($($prior.cacheRoot))"
    Remove-Item -LiteralPath $settings -Force
  }
}
$nm = Join-Path $project 'node_modules'
if (Test-Path -LiteralPath $nm) {
  $item = Get-Item -LiteralPath $nm -Force
  if ($item.LinkType -eq 'Junction' -and [IO.Path]::GetFullPath([string]$item.Target) -ne (Join-Path $cache 'dependencies\node_modules')) {
    Write-Host 'Removing node_modules junction that points to another cache'
    cmd /c rmdir "$nm" | Out-Null
  }
}

# --- Node
$nodeDir = Join-Path $runtimes "node-$NodeVersion"
$nodeExe = Join-Path $nodeDir 'node.exe'
if (!(Test-Path $nodeExe) -or (Get-Sha $nodeExe) -ne $nodeExeSha.ToUpperInvariant()) {
  Save-Url "$NodeBase/SHASUMS256.txt" (Join-Path $downloads 'node-SHASUMS256.txt')
  Save-Url "$NodeBase/$NodeZip" (Join-Path $downloads $NodeZip)
  $expected = ((Get-Content (Join-Path $downloads 'node-SHASUMS256.txt')) | Where-Object { $_ -match " $([regex]::Escape($NodeZip))$" }) -split '\s+' | Select-Object -First 1
  if ((Get-Sha (Join-Path $downloads $NodeZip)) -ne $expected.ToUpperInvariant()) { throw "Node ZIP SHA mismatch" }
  $tmp = Join-Path $cache 'x-node'
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  Expand-Archive -LiteralPath (Join-Path $downloads $NodeZip) -DestinationPath $tmp
  if (Test-Path $nodeDir) { Remove-Item -Recurse -Force $nodeDir }
  Move-Item (Join-Path $tmp "node-v$NodeVersion-win-x64") $nodeDir
  Remove-Item -Recurse -Force $tmp
  if ((Get-Sha $nodeExe) -ne $nodeExeSha.ToUpperInvariant()) { throw 'node.exe does not match development-runtime-lock.json' }
}
Write-Host "Node OK: $nodeExe"

# --- Electron
$electronDir = Join-Path $runtimes "electron-$ElectronVersion"
$electronExe = Join-Path $electronDir 'electron.exe'
if (!(Test-Path $electronExe) -or (Get-Sha $electronExe) -ne $electronExeSha.ToUpperInvariant()) {
  Save-Url $ElectronUrl (Join-Path $downloads $ElectronZip)
  if ((Get-Sha (Join-Path $downloads $ElectronZip)) -ne $ElectronZipSha) { throw 'Electron ZIP SHA mismatch' }
  if (Test-Path $electronDir) { Remove-Item -Recurse -Force $electronDir }
  Expand-Archive -LiteralPath (Join-Path $downloads $ElectronZip) -DestinationPath $electronDir
  if ((Get-Sha $electronExe) -ne $electronExeSha.ToUpperInvariant()) { throw 'electron.exe does not match development-runtime-lock.json' }
}
Write-Host "Electron OK: $electronExe"

# --- VC++ runtime (needed by native SQLite modules)
$appLocalVc = Join-Path $nodeDir 'vcruntime140.dll'
if (!(Test-Path (Join-Path $env:SystemRoot 'System32\vcruntime140.dll')) -and !(Test-Path $appLocalVc)) {
  $candidate = Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft\Edge\Application" -Recurse -Filter vcruntime140.dll -ErrorAction SilentlyContinue |
    Where-Object { (Get-AuthenticodeSignature $_.FullName).Status -eq 'Valid' } | Select-Object -First 1
  if ($candidate) {
    Copy-Item $candidate.FullName $appLocalVc
    Write-Host "VC++ runtime: using Microsoft-signed copy $($candidate.VersionInfo.FileVersion) (development only)"
  } else {
    throw 'VC++ runtime missing. Install the official Microsoft VC++ x64 redistributable (needs user approval), then rerun.'
  }
}
Write-Host 'VC++ runtime OK'

# --- pnpm
$pnpm = Join-Path $cache 'pnpm-cli\node_modules\.bin\pnpm.cmd'
$needPnpm = !(Test-Path $pnpm)
if (!$needPnpm) { $needPnpm = ((& $pnpm '--config.manage-package-manager-versions=false' --version) -ne $PnpmVersion) }
if ($needPnpm) {
  $savedPath = $env:Path
  try {
    $env:Path = "$nodeDir;$env:Path"
    & (Join-Path $nodeDir 'npm.cmd') install "pnpm@$PnpmVersion" --prefix (Join-Path $cache 'pnpm-cli') --registry $Registry --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'pnpm install failed' }
  } finally { $env:Path = $savedPath }
}
Write-Host "pnpm OK: $pnpm"

# --- Locked dependencies and cache link
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Setup-DevCache.ps1') -CacheRoot $cache -Registry $Registry
if ($LASTEXITCODE -ne 0) { throw 'Setup-DevCache.ps1 failed' }

if ($Verify) {
  $env:LUMI_BACKGROUND_TEST = '1'
  Push-Location -LiteralPath $project
  try {
    & $nodeExe scripts/verify.mjs
    if ($LASTEXITCODE -ne 0) { throw 'verify.mjs failed' }
  } finally { Pop-Location }
}
Write-Host 'Bootstrap complete.'

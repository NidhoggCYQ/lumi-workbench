# Prepare the external development cache for lumi-workbench on Windows x64.
# Works with Windows PowerShell 5.1 and PowerShell 7. Never launches a UI.
#
# Usage (from anywhere):
#   powershell -ExecutionPolicy Bypass -File tools\Setup-DevCache.ps1 -CacheRoot E:\Lumi-DevCache
#   ... -Registry https://registry.npmjs.org/      (default is the npmmirror mirror)
#
# Before running, put the official runtimes in the cache (see docs/开发环境.md):
#   <CacheRoot>\runtimes\node-24.22.0\node.exe        (+ vcruntime140.dll if no VC++ runtime is installed)
#   <CacheRoot>\runtimes\electron-45.4.1\electron.exe
#   <CacheRoot>\pnpm-cli\node_modules\.bin\pnpm.cmd   (pnpm 11.25.0)
# Package integrity is enforced by the frozen lockfiles regardless of registry.
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$CacheRoot,
  [string]$Registry = 'https://registry.npmmirror.com/',
  [switch]$SkipInstall
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$cache = [IO.Path]::GetFullPath($CacheRoot).TrimEnd('\', '/')
if ($cache -eq $project -or $cache.StartsWith($project + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Use a cache folder outside the source repository.'
}

function Require-Hash($File, $Sha) {
  if (!(Test-Path -LiteralPath $File -PathType Leaf)) { throw "Required file not found: $File" }
  $actual = (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash
  if ($actual -ne $Sha) { throw "SHA256 mismatch: $File" }
}
function Invoke-Checked($Program, [string[]]$Arguments) {
  & $Program @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE): $Program $($Arguments -join ' ')" }
}
function Write-Utf8($Path, $Text) {
  [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding $false))
}

$lock = Get-Content -Raw -LiteralPath (Join-Path $project 'build\development-runtime-lock.json') | ConvertFrom-Json
$nodeItem = $lock.components | Where-Object id -eq 'private-node'
$electronItem = $lock.components | Where-Object id -eq 'electron-executable'
$node = Join-Path $cache 'runtimes\node-24.22.0\node.exe'
Require-Hash $node $nodeItem.sha256
Require-Hash (Join-Path $cache 'runtimes\electron-45.4.1\electron.exe') $electronItem.sha256
if ((& $node --version) -ne 'v24.22.0') { throw 'Node runtime version check failed.' }
$pnpm = Join-Path $cache 'pnpm-cli\node_modules\.bin\pnpm.cmd'
if (!(Test-Path -LiteralPath $pnpm)) { throw "pnpm 11.25.0 not found at $pnpm" }

$local = Join-Path $project '.local'
$settings = Join-Path $local 'dev-paths.json'
$dependencies = Join-Path $cache 'dependencies'
$dsh = Join-Path $cache 'dsh-runtime'
$work = Join-Path $cache 'beatdesign-work'
New-Item -ItemType Directory -Path $local, (Join-Path $cache 'temp'), (Join-Path $cache 'pnpm-home') -Force | Out-Null

$saved = @{ Path = $env:Path; PNPM_HOME = $env:PNPM_HOME; TEMP = $env:TEMP; TMP = $env:TMP;
  U = $env:NPM_CONFIG_USERCONFIG; G = $env:NPM_CONFIG_GLOBALCONFIG; R = $env:NPM_CONFIG_REGISTRY }
try {
  $env:Path = (Split-Path -Parent $node) + ';' + $env:Path
  $env:PNPM_HOME = Join-Path $cache 'pnpm-home'
  $env:TEMP = Join-Path $cache 'temp'; $env:TMP = $env:TEMP
  $env:NPM_CONFIG_USERCONFIG = Join-Path $cache 'empty-user.npmrc'
  $env:NPM_CONFIG_GLOBALCONFIG = Join-Path $cache 'empty-global.npmrc'
  $env:NPM_CONFIG_REGISTRY = $Registry
  Write-Utf8 $env:NPM_CONFIG_USERCONFIG ''
  Write-Utf8 $env:NPM_CONFIG_GLOBALCONFIG ''
  if ((& $pnpm '--config.manage-package-manager-versions=false' --version) -ne '11.25.0') { throw 'Use pnpm 11.25.0.' }
  $argsInstall = @('install', '--frozen-lockfile', '--ignore-scripts',
    '--config.manage-package-manager-versions=false', '--config.package-manager-strict=false',
    "--registry=$Registry", '--store-dir', (Join-Path $cache 'pnpm-store'), '--fetch-retries=5')

  if (!$SkipInstall) {
    New-Item -ItemType Directory -Path $dependencies, $dsh -Force | Out-Null
    foreach ($name in @('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc')) {
      Copy-Item -LiteralPath (Join-Path $project $name) -Destination (Join-Path $dependencies $name) -Force
    }
    $dshSource = Join-Path $project 'integrations\agent\dsh\dependency-project'
    foreach ($name in @('package.json', 'pnpm-lock.yaml')) {
      Copy-Item -LiteralPath (Join-Path $dshSource $name) -Destination (Join-Path $dsh $name) -Force
    }
    foreach ($directory in @($dependencies, $dsh)) {
      Write-Host "== install $directory"
      Push-Location -LiteralPath $directory
      try { Invoke-Checked $pnpm $argsInstall } finally { Pop-Location }
    }
  }

  $nm = Join-Path $project 'node_modules'
  if (!(Test-Path -LiteralPath $nm)) {
    New-Item -ItemType Junction -Path $nm -Target (Join-Path $dependencies 'node_modules') | Out-Null
  }
  Write-Utf8 $settings (@{ cacheRoot = $cache; node = $node } | ConvertTo-Json)

  Write-Host '== sync BeatDesign working copy'
  Push-Location -LiteralPath $project
  try { Invoke-Checked $node @((Join-Path $project 'scripts\prepare-beatdesign.mjs')) } finally { Pop-Location }
  if (!$SkipInstall) {
    Write-Host "== install $work"
    Push-Location -LiteralPath $work
    try { Invoke-Checked $pnpm $argsInstall } finally { Pop-Location }
  }
} finally {
  $env:Path = $saved.Path; $env:PNPM_HOME = $saved.PNPM_HOME; $env:TEMP = $saved.TEMP; $env:TMP = $saved.TMP
  $env:NPM_CONFIG_USERCONFIG = $saved.U; $env:NPM_CONFIG_GLOBALCONFIG = $saved.G; $env:NPM_CONFIG_REGISTRY = $saved.R
}

foreach ($required in @(
  (Join-Path $dependencies 'node_modules\better-sqlite3\package.json'),
  (Join-Path $dependencies 'node_modules\vitest\package.json'),
  (Join-Path $dsh 'node_modules\@deepseek-ai\dsh-sdk-client\package.json'),
  (Join-Path $work 'node_modules\vite\package.json')
)) {
  if (!(Test-Path -LiteralPath $required -PathType Leaf)) { throw "Locked dependency is missing: $required" }
}
Write-Host "Ready. Node: $node"
Write-Host "Next: set LUMI_BACKGROUND_TEST=1 and run scripts/verify.mjs from $project"

<#
.SYNOPSIS
  Build a Windows x64 candidate from a fresh CLI Graph checkout, never from old private packages.
.DESCRIPTION
  Requires Git, Node 24, Python >=3.10, x64 .NET 10 SDK and exact separately obtained
  runtime/notice archives from scripts/windows-portable-runtime-pins.json.
  WebView2 and ZstdSharp are obtained from their official NuGet packages; this script
  checks expected hashes/signatures and uses an isolated local feed. It does not install
  software globally or contact/launch any AI vendor. It creates a candidate, not an
  approved public release, and does not promise byte-identical native binaries.
  Run in a fresh checkout with no build, upstream or generated package folders.
  The output workspace must be new and outside the source checkout.
#>
param(
  [Parameter(Mandatory=$true)][string]$OutputWork,
  [Parameter(Mandatory=$true)][string]$RuntimeDir,
  [Parameter(Mandatory=$true)][string]$WebView2Package,
  [Parameter(Mandatory=$true)][string]$ZstdSharpPackage,
  [ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedZstdSha256 = 'f6797192deebf4535f0601c2273e750da0c02062e30a3e4a3c4011b9ac22403a',
  [string]$UpstreamRepo, # optional local, verified public Agent Speed Git checkout (offline)
  [string]$Dotnet = 'dotnet',
  [string]$Node = 'node',
  [string]$Python = 'python',
  [switch]$BuildOnly
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
function Run([string]$Exe, [string[]]$Arguments) {
  & $Exe @Arguments
  if ($LASTEXITCODE -ne 0) { throw "FAILED: $Exe (exit $LASTEXITCODE)" }
}
function SHA([string]$File) { (Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash.ToLowerInvariant() }
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) { throw 'Windows x64 required' }
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Work = [IO.Path]::GetFullPath($OutputWork)
if ((Test-Path -LiteralPath $Work) -or $Work.Equals($Root,[StringComparison]::OrdinalIgnoreCase) -or $Work.StartsWith($Root+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Use a new output workspace outside the source checkout' }
$RuntimeDir = (Resolve-Path -LiteralPath $RuntimeDir).Path
$WebView2Package = (Resolve-Path -LiteralPath $WebView2Package).Path
$ZstdSharpPackage = (Resolve-Path -LiteralPath $ZstdSharpPackage).Path
if ($UpstreamRepo) { $UpstreamRepo = (Resolve-Path -LiteralPath $UpstreamRepo).Path }
if ((SHA $WebView2Package) -ne '911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60') { throw 'WEBVIEW2_DIGEST_MISMATCH' }
$ZstdPin='f6797192deebf4535f0601c2273e750da0c02062e30a3e4a3c4011b9ac22403a'
if ($ExpectedZstdSha256.ToLowerInvariant() -ne $ZstdPin -or (SHA $ZstdSharpPackage) -ne $ZstdPin) { throw 'ZSTDSHARP_DIGEST_MISMATCH' }
$Dotnet = (Get-Command $Dotnet -CommandType Application | Select-Object -First 1).Source
$Node = (Get-Command $Node -CommandType Application | Select-Object -First 1).Source
$Python = (Get-Command $Python -CommandType Application | Select-Object -First 1).Source
Push-Location $Root
try { $SdkVersion = (& $Dotnet --version).Trim(); $SdkExit = $LASTEXITCODE } finally { Pop-Location }
if ($SdkExit -or $SdkVersion -ne '10.0.405') { throw 'Pinned .NET 10.0.405 SDK required (see global.json)' }
$NodeVersion = (& $Node --version).Trim()
if ($LASTEXITCODE -or $NodeVersion -notmatch '^v24\.') { throw 'Node 24 required' }
if ((& $Node -p 'process.platform + "-" + process.arch').Trim() -ne 'win32-x64' -or $LASTEXITCODE) { throw 'Windows x64 Node required' }
Run $Python @('-c','import sys; assert sys.version_info >= (3,10)')
$EnvKeys=@('PATH','DOTNET_CLI_HOME','DOTNET_CLI_TELEMETRY_OPTOUT','DOTNET_GENERATE_ASPNET_CERTIFICATE','DOTNET_SKIP_FIRST_TIME_EXPERIENCE','DOTNET_NOLOGO','NUGET_PACKAGES','GIT_TERMINAL_PROMPT','GIT_CONFIG_NOSYSTEM','GIT_CONFIG_GLOBAL')
$EnvBefore=@{}
foreach ($Key in $EnvKeys) { $EnvBefore[$Key]=[Environment]::GetEnvironmentVariable($Key,'Process') }
Push-Location $Root
try {
  $SourceCommit = (& git rev-parse HEAD).Trim()
  if ($LASTEXITCODE -or $SourceCommit -notmatch '^[a-f0-9]{40}$') { throw 'Git checkout required' }
  $Changes = (& git status --porcelain --untracked-files=all)
  if ($LASTEXITCODE -or $Changes) { throw 'Use fresh clean tracked source' }
  foreach ($Rel in @('build','upstream','dist/core-windows-x64-session-preview','dist/windows-process-dlc','dist/dsh-windows-x64-session-preview','dist/kimi-code-windows-x64-session-preview','dist/minimax-code-windows-x64-session-preview')) {
    if (Test-Path -LiteralPath $Rel) { throw "Fresh checkout required: $Rel already exists" }
  }
  foreach ($Dir in @('collector/windows','collector/windows/isolated','collector/windows/minimax','collector/windows/tray','collector/windows/desktop')) {
    foreach ($Sub in @('obj','bin')) {
      if (Test-Path -LiteralPath (Join-Path $Dir $Sub)) { throw "Fresh checkout required: $Dir/$Sub already exists" }
    }
  }
  New-Item -ItemType Directory -Path $Work | Out-Null
  $env:PATH=(Split-Path -Parent $Dotnet)+';'+(Split-Path -Parent $Node)+';'+$env:PATH
  $env:DOTNET_CLI_HOME=Join-Path $Work 'dotnet-home'
  $env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
  $env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
  $env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
  $env:DOTNET_NOLOGO='1'
  $env:NUGET_PACKAGES=Join-Path $Work 'nuget-packages'
  $env:GIT_TERMINAL_PROMPT='0'
  $env:GIT_CONFIG_NOSYSTEM='1'
  $env:GIT_CONFIG_GLOBAL=Join-Path $Work 'empty-git-config'
  '' | Set-Content -Encoding ASCII -LiteralPath $env:GIT_CONFIG_GLOBAL
  Run $Dotnet @('nuget','verify','--all',$ZstdSharpPackage)
  $Feed=Join-Path $Work 'feed'
  New-Item -ItemType Directory -Path $Feed | Out-Null
  Copy-Item -LiteralPath $ZstdSharpPackage -Destination (Join-Path $Feed 'zstdsharp.port.0.8.8.nupkg')
  $Config=Join-Path $Work 'NuGet.config'
  '<configuration><packageSources><clear/><add key="pinned-local" value="feed"/></packageSources></configuration>' | Set-Content -Encoding UTF8 -LiteralPath $Config
  $Pinned='7c3a6373a0f688965d553614e3e44c872e9bafeb'
  $Upstream=Join-Path $Root 'upstream/agent-speed'
  New-Item -ItemType Directory -Path $Upstream | Out-Null
  Run git @('-C',$Upstream,'init','--quiet')
  Run git @('-C',$Upstream,'config','core.autocrlf','false')
  $UpstreamSource = if ($UpstreamRepo) { $UpstreamRepo } else { 'https://github.com/zoefix/agent-speed.git' }
  Run git @('-C',$Upstream,'-c','credential.helper=','fetch','--depth','1',$UpstreamSource,$Pinned)
  Run git @('-C',$Upstream,'checkout','--detach','FETCH_HEAD')
  if ((& git -C $Upstream rev-parse HEAD).Trim() -ne $Pinned) { throw 'UPSTREAM_COMMIT_MISMATCH' }
  Run git @('-C',$Upstream,'apply',(Join-Path $Root 'patches/agentspeed/p6-windows-scoped-task-metadata.patch'))
  Run git @('-C',$Upstream,'apply','--include=windows/**',(Join-Path $Root 'patches/agentspeed/p7-explicit-dsh-response-turn.patch'))
  Run git @('-C',$Upstream,'apply',(Join-Path $Root 'patches/agentspeed/p10-windows-isolated-text-parsers.patch'))
  function Build([string]$Project,[string]$Target,[string[]]$Props=@()) {
    $BuildProps=@($Props | Where-Object { $_ })
    Run $Dotnet (@('restore',$Project,'--configfile',$Config,'-p:NuGetAudit=false') + $BuildProps)
    Run $Dotnet (@('build',$Project,'--no-restore','-c','Release','-o',$Target,'-p:NuGetAudit=false','-p:ContinuousIntegrationBuild=true') + $BuildProps)
  }
  Build 'collector/windows/ModularWindowsProbe.csproj' 'build/modular-windows-probe' @('-p:UseAppHost=false')
  Run $Dotnet @('build/modular-windows-probe/ModularWindowsProbe.dll','--self-test')
  Run $Node @('tests/windows-modular-native-smoke.mjs')
  foreach ($Vendor in @('codex','dsh','kimi-code')) {
    $Obj = Join-Path $Root "build/isolated-obj/$Vendor/"
    Build 'collector/windows/isolated/IsolatedTextSession.csproj' "build/isolated-windows/$Vendor" @("-p:Vendor=$Vendor","-p:BaseIntermediateOutputPath=$Obj")
  }
  Build 'collector/windows/minimax/IsolatedMinimaxSession.csproj' 'build/isolated-windows/minimax-code'
  Build 'collector/windows/tray/GraphTray.csproj' 'build/windows-tray'
  Run $Dotnet @('build/windows-tray/CLI-Graph-Tray.dll','--self-test')
  Run $Node @('scripts/build-windows-preview.mjs')
  $Framework=Join-Path $Work 'framework.zip'
  Run $Python @('scripts/pack-windows-candidate.py','framework',$Root,$Framework)
  $Portable=Join-Path $Work 'portable-base.zip'
  Run $Python @('scripts/build-portable-windows.py','--graph-zip',$Framework,'--graph-sha256',(SHA $Framework),'--runtime-dir',$RuntimeDir,'--output',$Portable)
  $Base=Join-Path $Work 'portable-base'
  Expand-Archive -LiteralPath $Portable -DestinationPath $Base
  $Publish=Join-Path $Work 'desktop-publish'
  & (Join-Path $Root 'collector/windows/desktop/build-windows-desktop.ps1') -Dotnet $Dotnet -SdkPackage $WebView2Package -Output $Publish -Work (Join-Path $Work 'desktop-work')
  $Desktop=Join-Path $Work 'desktop'
  Run $Python @('scripts/package-windows-desktop.py',$Base,$Publish,$WebView2Package,$Desktop,'--expected-base-sha256',(SHA (Join-Path $Base 'PORTABLE-SHA256SUMS.txt')))
  $Candidate=Join-Path $Work 'CLI-Graph-Windows-x64-candidate.zip'
  Run $Python @('scripts/pack-windows-candidate.py','portable',$Desktop,$Candidate)
  $Result = [ordered]@{
    source_commit=$SourceCommit; upstream_commit=$Pinned; dotnet_sdk=$SdkVersion; node=$NodeVersion
    zstdsharp_sha256=(SHA $ZstdSharpPackage); webview2_sha256=(SHA $WebView2Package)
    framework_sha256=(SHA $Framework); candidate_sha256=(SHA $Candidate)
    desktop_smoke='not_run'; public_release_approved=$false
  }
  if (-not $BuildOnly) {
    # Never run the immutable candidate directory; test a fresh extracted copy.
    $Test=Join-Path $Work 'desktop-test'
    Expand-Archive -LiteralPath $Candidate -DestinationPath $Test
    Run $Python @('tests/windows-desktop-smoke.py',$Test)
    $Result.desktop_smoke='passed'
  }
  $Result | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Work 'build-evidence.json')
  $Result | ConvertTo-Json
} finally {
  Pop-Location
  foreach ($Key in $EnvKeys) { [Environment]::SetEnvironmentVariable($Key,$EnvBefore[$Key],'Process') }
}

param(
 [Parameter(Mandatory=$true)][string]$Dotnet,
 [Parameter(Mandatory=$true)][string]$SdkPackage,
 [Parameter(Mandatory=$true)][string]$Output,
 [Parameter(Mandatory=$true)][string]$Work
)
$ErrorActionPreference='Stop'
$Dotnet=(Resolve-Path -LiteralPath $Dotnet).Path
$SdkPackage=(Resolve-Path -LiteralPath $SdkPackage).Path
if((Get-FileHash -Algorithm SHA256 -LiteralPath $SdkPackage).Hash.ToLowerInvariant() -ne '911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60'){throw 'SDK_HASH_MISMATCH'}
if(Test-Path -LiteralPath $Output){throw 'Use a new output directory'}
if(Test-Path -LiteralPath $Work){throw 'Use a new build workspace'}
New-Item -ItemType Directory -Path $Work|Out-Null
$Work=(Resolve-Path -LiteralPath $Work).Path
$env:DOTNET_CLI_HOME=Join-Path $Work 'dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_NOLOGO='1'
$env:NUGET_PACKAGES=Join-Path $Work 'packages'
& $Dotnet nuget verify --all $SdkPackage
if($LASTEXITCODE){throw 'SDK_SIGNATURE_VERIFY_FAILED'}
$feed=Join-Path $Work 'feed'
New-Item -ItemType Directory -Path $feed|Out-Null
Copy-Item -LiteralPath $SdkPackage -Destination (Join-Path $feed 'microsoft.web.webview2.1.0.3650.58.nupkg')
$config=Join-Path $Work 'NuGet.config'
'<configuration><packageSources><clear/><add key="pinned-local" value="feed"/></packageSources></configuration>' | Set-Content -Encoding UTF8 -LiteralPath $config
$project=Join-Path $PSScriptRoot 'GraphDesktop.csproj'
& $Dotnet restore $project --configfile $config --locked-mode
if($LASTEXITCODE){throw 'RESTORE_FAILED'}
& $Dotnet publish $project --no-restore -c Release -o $Output
if($LASTEXITCODE){throw 'PUBLISH_FAILED'}

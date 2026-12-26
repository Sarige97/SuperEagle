# Run with PowerShell 7 after building the web front end with node build.cjs.
[CmdletBinding()]
param(
    [string]$BuildRoot = (Join-Path $env:TEMP 'SuperEagle-build'),
    [string]$OutputDir = (Join-Path $PSScriptRoot '..\release'),
    [string]$RuntimeDir,
    [string]$NoticesDir,
    [switch]$LightOnly,
    [switch]$SkipCompile,
    [switch]$Offline,
    [switch]$RunTests,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$target = 'x86_64-pc-windows-msvc'
$BuildRoot = [IO.Path]::GetFullPath($BuildRoot)
$OutputDir = [IO.Path]::GetFullPath($OutputDir)
$entry = Join-Path $root 'dist\index.html'
$binary = Join-Path $BuildRoot "target\$target\release\SuperEagle.exe"
$manifest = Join-Path $root 'src-tauri\Cargo.toml'
if (!(Test-Path -LiteralPath $entry -PathType Leaf)) { throw "Missing $entry. Build the front end first." }
if (!$LightOnly) {
    $wvBase = Join-Path (Split-Path $BuildRoot) 'SuperEagle-webview'
    if (!$RuntimeDir) {
        $available = @(Get-ChildItem -Directory -LiteralPath (Join-Path $wvBase 'WebView2Runtime') -Filter 'Microsoft.WebView2.FixedVersionRuntime.*.x64')
        if ($available.Count -ne 1) { throw 'Please pass -RuntimeDir <directory containing msedgewebview2.exe>.' }
        $RuntimeDir = $available[0].FullName
    }
    if (!$NoticesDir) { $NoticesDir = Join-Path $wvBase 'Notices' }
    $runtimeExe = Join-Path $RuntimeDir 'msedgewebview2.exe'
    $signature = Get-AuthenticodeSignature -FilePath $runtimeExe
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
        throw 'Microsoft WebView2 signature check failed.'
    }
    foreach ($name in 'WebView2-Notice.txt','WebView2-License-zh-cn.html','WebView2-License-en-us.html') {
        if (!(Test-Path -LiteralPath (Join-Path $NoticesDir $name) -PathType Leaf)) { throw "Missing runtime license: $name" }
    }
}
[void][IO.Directory]::CreateDirectory($BuildRoot)
[void][IO.Directory]::CreateDirectory($OutputDir)

function Invoke-SuperEagleCargo {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (!(Test-Path -LiteralPath $vswhere)) { throw 'Visual Studio Build Tools with MSVC are required to build from source.' }
    $vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (!$vs) { throw 'Cannot locate the MSVC toolset.' }
    $vc = (Get-ChildItem -Directory -LiteralPath (Join-Path $vs 'VC\Tools\MSVC') |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'lib\x64\msvcrt.lib') } |
        Sort-Object -Descending -Property { [version]$_.Name } | Select-Object -First 1).FullName
    $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10'
    $sv = (Get-ChildItem -Directory -LiteralPath (Join-Path $sdk 'Lib') |
        Where-Object { (Test-Path -LiteralPath (Join-Path $_.FullName 'um\x64\kernel32.lib')) -and
                       (Test-Path -LiteralPath (Join-Path $_.FullName 'ucrt\x64\libucrt.lib')) -and
                       (Test-Path -LiteralPath (Join-Path $sdk "bin\$($_.Name)\x64\rc.exe")) } |
        Sort-Object -Descending -Property { [version]$_.Name } | Select-Object -First 1).Name
    if (!$vc -or !$sv) { throw 'Cannot locate matching MSVC and Windows SDK development libraries.' }
    $buildEnv = @{
        CARGO_HOME = (Join-Path $BuildRoot 'cargo')
        CARGO_TARGET_DIR = (Join-Path $BuildRoot 'target')
        CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = "$vc\bin\Hostx64\x64\link.exe"
        CARGO_BUILD_JOBS = '5'
        RUSTFLAGS = '-C target-feature=+crt-static'
        VCINSTALLDIR = "$vc\"
        LIB = "$vc\lib\x64;$sdk\Lib\$sv\um\x64;$sdk\Lib\$sv\ucrt\x64"
        INCLUDE = "$vc\include;$sdk\Include\$sv\um;$sdk\Include\$sv\ucrt;$sdk\Include\$sv\shared;$sdk\Include\$sv\winrt"
        PATH = "$vc\bin\Hostx64\x64;$sdk\bin\$sv\x64;$env:PATH"
        TAURI_CONFIG = [System.Management.Automation.Language.NullString]::Value
        TEMP = $BuildRoot
        TMP = $BuildRoot
    }
    $old = @{}
    try {
        foreach ($key in $buildEnv.Keys) {
            $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
            [Environment]::SetEnvironmentVariable($key,$buildEnv[$key],'Process')
        }
        $options = @('--manifest-path',$manifest,'--target',$target,'--locked','--release')
        if ($Offline) { $options += '--offline' }
        & cargo build @options
        if ($LASTEXITCODE -ne 0) { throw 'Release build failed.' }
        if ($RunTests) {
            & cargo test @options
            if ($LASTEXITCODE -ne 0) { throw 'Release tests failed.' }
        }
    } finally {
        foreach ($key in $old.Keys) {
            $value = $old[$key] ?? [System.Management.Automation.Language.NullString]::Value
            [Environment]::SetEnvironmentVariable($key,$value,'Process')
        }
    }
}

function Get-SuperEagleNotices {
    $cache = Join-Path $BuildRoot 'cargo'
    $registry = Join-Path $cache 'registry\src\index.crates.io-1949cf8c6b5b557f'
    $oldHome = $env:CARGO_HOME
    try {
        $env:CARGO_HOME = $cache
        $packages = & cargo tree --manifest-path $manifest --target $target --locked --offline --edges normal --prefix none
        if ($LASTEXITCODE -ne 0) { throw 'Cannot enumerate Rust dependencies.' }
    } finally { $env:CARGO_HOME = $oldHome }
    $output = [Text.StringBuilder]::new()
    $seen = @{}
    foreach ($row in ($packages | Sort-Object)) {
        if ($row -notmatch '^([\w-]+) v(\S+)' -or $Matches[1] -eq 'supereagle') { continue }
        $name = $Matches[1]
        $version = $Matches[2]
        if ($seen["$name-$version"]) { continue }
        $seen["$name-$version"] = $true
        $folder = Join-Path $registry "$name-$version"
        $meta = Get-Content -LiteralPath (Join-Path $folder 'Cargo.toml') -Raw
        $license = [regex]::Match($meta,'(?m)^license = "([^"]+)"').Groups[1].Value
        [void]$output.AppendLine("===== $name $version    $license =====")
        [void]$output.AppendLine("https://crates.io/crates/$name/$version")
        foreach ($file in [IO.Directory]::EnumerateFiles($folder)) {
            if ([IO.Path]::GetFileName($file) -match '^(LICENSE|LICENCE|NOTICE|COPYRIGHT|UNLICENSE|COPYING)([.-].+)?$') {
                [void]$output.AppendLine([IO.Path]::GetFileName($file))
                [void]$output.AppendLine([IO.File]::ReadAllText($file))
            }
        }
        [void]$output.AppendLine()
    }
    $output.ToString()
}

function Write-SuperEagleZip {
    param([string]$Variant)
    $zipPath = Join-Path $OutputDir "SuperEagle-Windows-x64-$Variant.zip"
    if ((Test-Path -LiteralPath $zipPath) -and !$Force) { throw "Already exists: $zipPath. Use -Force to refresh." }
    $partial = Join-Path $OutputDir ("SuperEagle-" + [guid]::NewGuid().ToString('N') + '.tmp')
    $archive = [IO.Compression.ZipFile]::Open($partial,[IO.Compression.ZipArchiveMode]::Create)
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$binary,'SuperEagle/SuperEagle.exe',[IO.Compression.CompressionLevel]::Optimal)
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root '使用说明.txt'),'SuperEagle/使用说明.txt')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root 'node_modules\vue\LICENSE'),'SuperEagle/Notices/Vue-LICENSE.txt')
        $stream = $archive.CreateEntry('SuperEagle/Notices/Rust-dependencies.txt').Open()
        try { $stream.Write([Text.Encoding]::UTF8.GetBytes($rustNotices)) } finally { $stream.Dispose() }
        if ($Variant -eq 'Offline') {
            foreach ($folder in @(@{src=$RuntimeDir;dst='WebView2Runtime'},@{src=$NoticesDir;dst='Notices'})) {
                $base = [IO.Path]::GetFullPath($folder.src)
                foreach ($file in (Get-ChildItem -LiteralPath $base -Recurse -Force -File)) {
                    if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link in runtime.' }
                    $part = [IO.Path]::GetRelativePath($base,$file.FullName).Replace('\','/')
                    $dest = 'SuperEagle/' + $folder.dst + '/' + $part
                    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$dest,[IO.Compression.CompressionLevel]::Optimal)
                }
            }
        }
    } finally {
        $archive.Dispose()
    }
    $check = [IO.Compression.ZipFile]::OpenRead($partial)
    try {
        if ($check.GetEntry('SuperEagle/SuperEagle.exe').Length -ne (Get-Item -LiteralPath $binary).Length) { throw 'Missing executable.' }
        if (($Variant -eq 'Offline') -and !$check.GetEntry('SuperEagle/WebView2Runtime/msedgewebview2.exe')) { throw 'Missing runtime.' }
    } finally { $check.Dispose() }
    [IO.File]::Move($partial,$zipPath,[bool]$Force)
    Get-Item -LiteralPath $zipPath | Select-Object FullName,Length
}

if (!$SkipCompile) { Invoke-SuperEagleCargo }
if (!(Test-Path -LiteralPath $binary -PathType Leaf)) { throw "Missing $binary" }
$rustNotices = Get-SuperEagleNotices
Write-SuperEagleZip -Variant 'Light'
if (!$LightOnly) { Write-SuperEagleZip -Variant 'Offline' }


#Requires -Version 7.0
[CmdletBinding()]
param(
    [switch] $Fixture,
    [switch] $VerifyOnly,
    [switch] $CheckOnly,
    [switch] $Preview,
    [switch] $WindowChecks,
    [switch] $Offline,
    [string] $NodeZip,
    [ValidatePattern('^[a-zA-Z0-9-]{1,24}$')] [string] $Revision
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$game = Split-Path -Parent $PSScriptRoot
$project = Split-Path -Parent $game
$release = Join-Path $project 'release'
if ($Preview) { $release = Join-Path $project 'tmp\desktop-previews' }
$version = '0.1.5'
$name = "Frontier-Windows-x64-v$version"
if ($Revision) { $name += "-$Revision" }
$target = Join-Path $release $name
$archive = "$target.zip"
$node = 'node-v24.24.0-win-x64'
$zipHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$exeHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$inputs = @{}

function New-GameDirectory([string] $Path) {
    [void][IO.Directory]::CreateDirectory($Path)
    return [IO.Path]::GetFullPath($Path)
}

function Assert-FileHash([string] $Path, [string] $Expected) {
    $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    if ($actual -ne $Expected) { throw "SHA-256 校验失败，文件 $Path，得到 $actual" }
}

function Copy-BuildInput([string] $Source, [string] $Destination) {
    [IO.File]::Copy($Source, $Destination, $false)
    $inputs[$Source] = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash
}

function Copy-NodeRuntime([string] $Output) {
    $zipPath = $NodeZip
    if (-not $zipPath) {
        $cache = Join-Path $env:LOCALAPPDATA 'FrontierTable\build-cache'
        $zipPath = Join-Path $cache "$node.zip"
        if (-not (Test-Path -LiteralPath $zipPath -PathType Leaf)) {
            if ($Offline) { throw "离线构建找不到 $zipPath。可用 -NodeZip 指定已下载的官方 zip。" }
            [void](New-GameDirectory $cache)
            $download = Join-Path $work "$node.zip"
            $url = "https://nodejs.org/dist/v24.24.0/$node.zip"
            Write-Host "从 Node.js 官方站下载 $node.zip"
            Invoke-WebRequest -Uri $url -OutFile $download -TimeoutSec 180 -MaximumRetryCount 2
            Assert-FileHash $download $zipHash
            [IO.File]::Copy($download, $zipPath, $false)
        }
    }
    $zipPath = (Resolve-Path -LiteralPath $zipPath).Path
    Assert-FileHash $zipPath $zipHash
    $bundle = [IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        foreach ($entry in @{'node.exe' = 'node.exe'; 'LICENSE' = 'LICENSE-node.txt'}.GetEnumerator()) {
            $item = $bundle.GetEntry("$node/$($entry.Key)")
            if (-not $item) { throw "Node.js 缺少 $($entry.Key)" }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($item, (Join-Path $Output $entry.Value))
        }
    }
    finally { $bundle.Dispose() }
    Assert-FileHash (Join-Path $Output 'node.exe') $exeHash
}

function Copy-WebViewRuntime([string] $Output, [string] $Runtime) {
    $id = 'microsoft.web.webview2'
    $sdk = '1.0.2903.40'
    $name = "$id.$sdk.nupkg"
    $sha = 'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74'
    $cache = New-GameDirectory (Join-Path $env:LOCALAPPDATA 'FrontierTable\build-cache')
    $path = Join-Path $cache $name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        if ($Offline) { throw "离线构建找不到 $path。" }
        $download = Join-Path $work $name
        Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/$id/$sdk/$name" -OutFile $download -TimeoutSec 180 -MaximumRetryCount 2
        Assert-FileHash $download $sha
        [IO.File]::Copy($download, $path, $false)
    }
    Assert-FileHash $path $sha
    $files = @{
        'lib/net462/Microsoft.Web.WebView2.Core.dll' = Join-Path $Output 'Microsoft.Web.WebView2.Core.dll'
        'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = Join-Path $Output 'Microsoft.Web.WebView2.WinForms.dll'
        'runtimes/win-x64/native/WebView2Loader.dll' = Join-Path $Output 'WebView2Loader.dll'
        'LICENSE.txt' = Join-Path $Runtime 'LICENSE-WebView2.txt'
        'NOTICE.txt' = Join-Path $Runtime 'NOTICE-WebView2.txt'
    }
    $bundle = [IO.Compression.ZipFile]::OpenRead($path)
    try {
        foreach ($entry in $files.GetEnumerator()) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($bundle.GetEntry($entry.Key), $entry.Value)
        }
    }
    finally { $bundle.Dispose() }
}

function Copy-GameFiles([string] $Output) {
    if ($Fixture) {
        # Test the packaged host while the front end is being developed.
        $engine = New-GameDirectory (Join-Path $Output 'core')
        Set-Content -LiteralPath (Join-Path $Output 'index.html') -Encoding utf8NoBOM -Value '<!doctype html><title>Test</title>'
        Set-Content -LiteralPath (Join-Path $Output 'web-files.json') -Encoding utf8NoBOM -Value '["index.html","core/engine.js"]'
        Set-Content -LiteralPath (Join-Path $engine 'engine.js') -Encoding utf8NoBOM -Value @'
"use strict";
module.exports = {
  create: ({players}) => ({phase:"start",round:1,actor:0,players}),
  view: (s,i) => ({phase:s.phase, options:s.actor===i ? [{id:"test"}] : []}),
  act: (s,i,a) => {
    if (s.actor!==i || a.id!=="test") throw Error("test");
    return {...s,actor:1};
  },
  advanceBots: s => s
};
'@
        return
    }
    $manifest = Join-Path $game 'web-files.json'
    $files = Get-Content -LiteralPath $manifest -Raw -Encoding utf8 | ConvertFrom-Json -NoEnumerate
    if ($files -isnot [array]) { throw '网页资源清单格式错误' }
    foreach ($required in @('index.html', 'app.js', 'core/engine.js', 'core/data.js', 'assets/logo.png')) {
        if ($files -cnotcontains $required) { throw "资源清单缺少 $required" }
    }
    foreach ($file in $files) {
        if ($file -isnot [string] -or $file -match '[\\:\x00?#]|(^|/)(\.|/|$)|^(host|windows|android|tests)/|^web-files\.json$') {
            throw "资源清单路径无效 $file"
        }
        $source = $game
        foreach ($part in $file.Split('/')) {
            $source = Join-Path $source $part
            if ((Get-Item -LiteralPath $source).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "资源清单不支持链接 $file"
            }
        }
        $destination = Join-Path $Output $file
        [void](New-GameDirectory (Split-Path -Parent $destination))
        Copy-BuildInput $source $destination
    }
    Copy-BuildInput $manifest (Join-Path $Output 'web-files.json')
}

function New-Launcher([string] $Output) {
    foreach ($sourceName in @('IconWriter.cs', 'FrontierLauncher.cs', 'OfflineWindow.cs', 'DesktopPipe.cs', 'Smoke.cs', 'build.ps1')) {
        $source = Join-Path $PSScriptRoot $sourceName
        $inputs[$source] = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
    }
    $tool = Join-Path $work 'IconWriter.exe'
    $icon = Join-Path $work 'Frontier.ico'
    & $compiler /nologo /target:exe /platform:x64 /codepage:65001 /reference:System.Drawing.dll "/out:$tool" (Join-Path $PSScriptRoot 'IconWriter.cs')
    if ($LASTEXITCODE -ne 0) { throw '图标编译失败' }
    $bird = Join-Path $game 'assets\bird.png'
    $sourceHash = (Get-FileHash -LiteralPath $bird -Algorithm SHA256).Hash
    & $tool $bird $icon
    if ($LASTEXITCODE -ne 0) { throw '图标生成失败' }
    Assert-FileHash $bird $sourceHash
    $options = @(
        '/nologo', '/target:winexe', '/platform:x64', '/codepage:65001', '/optimize+', '/warnaserror+',
        '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll', '/reference:System.Web.Extensions.dll',
        "/reference:$package\Microsoft.Web.WebView2.Core.dll", "/reference:$package\Microsoft.Web.WebView2.WinForms.dll",
        "/win32icon:$icon", "/out:$Output",
        (Join-Path $PSScriptRoot 'FrontierLauncher.cs'), (Join-Path $PSScriptRoot 'OfflineWindow.cs'),
        (Join-Path $PSScriptRoot 'DesktopPipe.cs'),
        (Join-Path $PSScriptRoot 'Smoke.cs')
    )
    & $compiler @options
    if ($LASTEXITCODE -ne 0) { throw '启动器编译失败' }
    if ($WindowChecks -and -not ($Fixture -or $CheckOnly)) {
        $checker = Join-Path $PSScriptRoot 'WindowCheck.cs'
        $inputs[$checker] = (Get-FileHash -LiteralPath $checker -Algorithm SHA256).Hash
        $checkOptions = @($options | Where-Object { $_ -notlike '/out:*' })
        & $compiler /main:FrontierTable.WindowCheck "/out:$work\WindowCheck.exe" @checkOptions $checker
        if ($LASTEXITCODE -ne 0) { throw '离线窗口测试编译失败' }
    }
    $metadata = [Diagnostics.FileVersionInfo]::GetVersionInfo($Output)
    if ($metadata.FileVersion -ne "$version.0") { throw '启动器与分发版本号不一致' }
}

function Test-BundledWindow([string] $Directory) {
    # This helper and its profile only exist in a second, disposable extraction.
    $binary = Join-Path $Directory 'WindowCheck.exe'
    [IO.File]::Copy((Join-Path $work 'WindowCheck.exe'), $binary, $false)
    $log = Join-Path $Directory 'qa-window\check.log'
    foreach ($scenario in @('solo', 'resume', 'lobby', 'import', 'enterprise', 'draft-resume', 'practice', 'infected')) {
        # Launch the temporary helper directly. Shell activation can block
        # before returning a process handle, making the exit timeout useless.
        $info = [Diagnostics.ProcessStartInfo]::new($binary)
        $info.WorkingDirectory = $Directory
        $info.UseShellExecute = $false
        $info.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
        $info.CreateNoWindow = $true
        $info.ArgumentList.Add($scenario)
        $process = [Diagnostics.Process]::Start($info)
        if (-not $process.WaitForExit(45000)) { throw "离线窗口测试超时 $scenario" }
        if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Encoding utf8 -Tail 1 | Write-Host }
        if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $log)) {
            if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Encoding utf8 | Write-Host }
            throw "离线窗口测试失败 $scenario $($process.ExitCode)"
        }
    }
}

function Test-PackagedHost([string] $Launcher, [string] $Stage) {
    Write-Host "正在验证 $Stage"
    $report = Join-Path $work "$Stage.log"
    $argsInfo = [Diagnostics.ProcessStartInfo]::new($Launcher)
    $argsInfo.WorkingDirectory = Split-Path -Parent $Launcher
    $argsInfo.UseShellExecute = $false
    $argsInfo.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
    $argsInfo.CreateNoWindow = $true
    $argsInfo.ArgumentList.Add('--smoke')
    $preferredReport = $report
    if ($Stage -eq '压缩包解压目录') {
        $preferredReport = Join-Path ([IO.Path]::GetTempPath()) ('FrontierReport-' + [Guid]::NewGuid().ToString('N') + '.log')
    }
    $argsInfo.ArgumentList.Add($preferredReport)
    $process = [Diagnostics.Process]::Start($argsInfo)
    if (-not $process.WaitForExit(90000)) {
        throw "启动器自检超时 $Stage"
    }
    $localReport = Join-Path $argsInfo.WorkingDirectory 'FrontierSmoke.log'
    if ($preferredReport -ne $report -and (Test-Path -LiteralPath $preferredReport -PathType Leaf)) {
        [IO.File]::Copy($preferredReport, $report, $false)
        Remove-Item -LiteralPath $preferredReport
    }
    if (-not (Test-Path -LiteralPath $report) -and (Test-Path -LiteralPath $localReport)) {
        Write-Host '系统临时路径不可写，已从程序目录取得自检日志。'
        [IO.File]::Copy($localReport, $report, $false)
        Remove-Item -LiteralPath $localReport
    }
    if (Test-Path -LiteralPath $report) { Get-Content -LiteralPath $report -Encoding utf8 | Write-Host }
    if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $report)) {
        throw "启动器自检失败 $Stage，退出码 $($process.ExitCode)"
    }
}

if (-not $IsWindows -or -not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw '请在带 .NET Framework 4.8 的 Windows x64 设备上构建'
}
if (-not ($Fixture -or $VerifyOnly -or $CheckOnly) -and ((Test-Path -LiteralPath $target) -or (Test-Path -LiteralPath $archive))) {
    throw "现有版本已保留，使用 -Revision r2 等新后缀。如需定位现有版本，请查看 $target"
}
# Build on the same volume as the release so that the real runtime sees
# the same local storage conditions as the copy that will be distributed.
$temp = New-GameDirectory (Join-Path $project 'tmp')
if ((Get-Item -LiteralPath $temp).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "请使用项目内的本地临时目录 $temp"
}
$folder = 'FrontierBuild-' + [Guid]::NewGuid().ToString('N')
$work = New-GameDirectory (Join-Path $temp $folder)
try {
    $package = New-GameDirectory (Join-Path $work $name)
    $runtime = New-GameDirectory (Join-Path $package 'runtime')
    $scripts = New-GameDirectory (Join-Path $runtime 'host')
    $web = New-GameDirectory (Join-Path $runtime 'game')
    $exe = '游城拓荒.exe'
    $launcher = Join-Path $package $exe
    Copy-WebViewRuntime $package $runtime
    New-Launcher $launcher
    Copy-NodeRuntime $runtime
    Copy-GameFiles $web
    foreach ($script in @('session.js', 'server.cjs', 'discovery.cjs', 'storage.cjs')) {
        Copy-BuildInput (Join-Path $game "host\$script") (Join-Path $scripts $script)
    }
    Copy-BuildInput (Join-Path $PSScriptRoot 'desktop.cjs') (Join-Path $runtime 'desktop.cjs')
    if (-not $Fixture) {
        Copy-BuildInput (Join-Path $game 'vendor\qrcode-LICENSE.txt') (Join-Path $runtime 'LICENSE-qrcode.txt')
        $guide = Join-Path $game '开始游戏.txt'
        if (-not ($VerifyOnly -or $CheckOnly) -or (Test-Path -LiteralPath $guide -PathType Leaf)) {
            Copy-BuildInput $guide (Join-Path $package '开始游戏.txt')
        }
    }
    Test-PackagedHost $launcher '构建目录'
    if ($CheckOnly) {
        Write-Host "v$version 无窗口自检通过。未生成压缩包，未发布。"
        return
    }
    $zip = Join-Path $work "$name.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($package, $zip, [IO.Compression.CompressionLevel]::Optimal, $true, [Text.Encoding]::UTF8)
    $extract = New-GameDirectory (Join-Path $work '解压 测试')
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $extract, [Text.Encoding]::UTF8)
    $reopened = Join-Path $extract $name
    foreach ($file in Get-ChildItem -LiteralPath $package -File -Force -Recurse) {
        $rel = [IO.Path]::GetRelativePath($package, $file.FullName)
        Assert-FileHash (Join-Path $reopened $rel) (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    }
    Test-PackagedHost (Join-Path $reopened $exe) '压缩包解压目录'
    if ($WindowChecks -and -not $Fixture) { Test-BundledWindow $reopened }
    if ($Fixture) {
        Write-Host '演练通过，未发布程序或复制网页资源。'
    } elseif ($VerifyOnly) {
        Write-Host "试玩构建通过，压缩包 $([math]::Round((Get-Item -LiteralPath $zip).Length/1MB, 1)) MiB。未发布。"
    } else {
        # Detect source changes during a build instead of publishing mixed revisions.
        foreach ($pair in $inputs.GetEnumerator()) { Assert-FileHash $pair.Key $pair.Value }
        [void](New-GameDirectory $release)
        [IO.File]::Copy($zip, $archive, $false)
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $release, [Text.Encoding]::UTF8)
        $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
        [IO.File]::WriteAllText("$archive.sha256", $hash.ToLowerInvariant() + "  $name.zip" + [Environment]::NewLine, [Text.Encoding]::ASCII)
        Write-Host "程序 $(Join-Path $target $exe)"
        Write-Host "压缩包 $archive"
        Write-Host "SHA-256 $hash"
    }
}
finally {
    # Only our unique scratch directory, never an existing installation or save.
    $real = (Resolve-Path -LiteralPath $work).Path
    if ((Split-Path -Parent $real) -ne $temp -or (Split-Path -Leaf $real) -cne $folder -or
        (Get-Item -LiteralPath $real).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "请核对临时构建目录 $real"
    }
    # WebView2 may finish releasing temporary profile files after the form closes.
    for ($attempt = 1; $attempt -le 10; $attempt++) {
        if (-not (Test-Path -LiteralPath $real)) { break }
        if ((Resolve-Path -LiteralPath $real).Path -ne $work -or
            (Get-Item -LiteralPath $real).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "请核对临时构建目录 $real"
        }
        try { Remove-Item -LiteralPath $real -Recurse -Force -ErrorAction Stop; break }
        catch {
            if ($attempt -eq 10) { throw }
            Start-Sleep -Milliseconds 350
        }
    }
}

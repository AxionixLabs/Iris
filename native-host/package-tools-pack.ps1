param(
    [string]$ScrcpyDir = '',
    [string]$FfmpegPath = '',
    [string]$AppleDriverMsi = '',
    [string]$OutputDirectory = (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist\tools'),
    [switch]$PublishToZDrive
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Resolve-RealFilePath([string]$Candidate) {
    if ([string]::IsNullOrWhiteSpace($Candidate) -or -not (Test-Path -LiteralPath $Candidate)) { return '' }
    $item = Get-Item -LiteralPath $Candidate
    if ($item.LinkType -and $item.Target) {
        $target = if ($item.Target -is [Array]) { $item.Target[0] } else { [string]$item.Target }
        if ([IO.Path]::IsPathRooted($target) -and (Test-Path -LiteralPath $target)) { return (Get-Item -LiteralPath $target).FullName }
    }
    return $item.FullName
}

function Find-LocalScrcpyDir([string]$ExplicitDir) {
    if (-not [string]::IsNullOrWhiteSpace($ExplicitDir)) {
        $dir = [IO.Path]::GetFullPath($ExplicitDir)
        if ((Test-Path -LiteralPath (Join-Path $dir 'scrcpy.exe')) -and (Test-Path -LiteralPath (Join-Path $dir 'scrcpy-server'))) {
            return $dir
        }
        throw "指定的 scrcpy 目录缺少 scrcpy.exe 或 scrcpy-server：$dir"
    }
    $candidates = New-Object System.Collections.Generic.List[string]
    $cmd = Get-Command scrcpy.exe -ErrorAction SilentlyContinue
    if ($cmd) { $candidates.Add($cmd.Source) }
    $wingetPkg = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
    if (Test-Path -LiteralPath $wingetPkg) {
        Get-ChildItem -LiteralPath $wingetPkg -Directory -Filter 'Genymobile.scrcpy_*' -ErrorAction SilentlyContinue | ForEach-Object {
            Get-ChildItem -LiteralPath $_.FullName -Recurse -Filter 'scrcpy.exe' -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add($_.FullName)
            }
        }
    }
    foreach ($c in $candidates) {
        $real = Resolve-RealFilePath $c
        if ($real.Length -eq 0) { continue }
        $dir = Split-Path -Parent $real
        if ((Test-Path -LiteralPath (Join-Path $dir 'scrcpy.exe')) -and (Test-Path -LiteralPath (Join-Path $dir 'scrcpy-server'))) {
            return $dir
        }
    }
    throw '未在本机找到包含 scrcpy.exe 与 scrcpy-server 的目录，请通过 -ScrcpyDir 指定'
}

function Find-LocalFfmpegExe([string]$ExplicitPath) {
    if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
        $real = Resolve-RealFilePath $ExplicitPath
        if ($real.Length -gt 0 -and (Test-Path -LiteralPath $real)) { return $real }
        throw "指定的 ffmpeg.exe 不存在：$ExplicitPath"
    }
    $candidates = New-Object System.Collections.Generic.List[string]
    $wingetPkg = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
    if (Test-Path -LiteralPath $wingetPkg) {
        Get-ChildItem -LiteralPath $wingetPkg -Directory -Filter 'Gyan.FFmpeg_*' -ErrorAction SilentlyContinue | ForEach-Object {
            Get-ChildItem -LiteralPath $_.FullName -Recurse -Filter 'ffmpeg.exe' -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add($_.FullName)
            }
        }
    }
    $cmd = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue
    if ($cmd) { $candidates.Add($cmd.Source) }
    foreach ($c in $candidates) {
        $real = Resolve-RealFilePath $c
        if ($real.Length -gt 0 -and (Test-Path -LiteralPath $real)) {
            # 跳过 WinGet 0KB AppExecutionAlias / 占位符，只取真实大于 1MB 的 ffmpeg.exe
            if ((Get-Item -LiteralPath $real).Length -gt 1048576) { return $real }
        }
    }
    throw '未在本机找到真实 ffmpeg.exe，请通过 -FfmpegPath 指定'
}

function Read-ScrcpyVersion([string]$ExePath) {
    try {
        $out = (& $ExePath --version 2>&1 | Out-String)
        if ($out -match 'scrcpy\s+([0-9]+(?:\.[0-9]+){1,3})') { return $Matches[1] }
    } catch { }
    return 'unknown'
}

function Read-FfmpegVersion([string]$ExePath) {
    try {
        $out = (& $ExePath -version 2>&1 | Select-Object -First 1 | Out-String)
        if ($out -match 'ffmpeg\s+version\s+([^\s]+)') {
            $raw = $Matches[1].Trim()
            if ($raw -match '^([0-9]+(?:\.[0-9]+){1,3})') { return $Matches[1] }
            return ($raw -replace '[^A-Za-z0-9._-]', '')
        }
    } catch { }
    return 'unknown'
}

function Find-LocalAppleDriverMsi([string]$ExplicitPath) {
    $candidates = New-Object System.Collections.Generic.List[object]
    if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
        $real = Resolve-RealFilePath $ExplicitPath
        if ($real.Length -eq 0 -or -not (Test-Path -LiteralPath $real)) {
            throw "指定的 Apple USB 驱动 MSI 不存在：$ExplicitPath"
        }
        $candidates.Add([pscustomobject]@{ Path = $real; Version = '' })
    } else {
        $prodRoot = 'HKLM:\SOFTWARE\Classes\Installer\Products'
        if (Test-Path $prodRoot) {
            Get-ChildItem $prodRoot -ErrorAction SilentlyContinue | ForEach-Object {
                $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
                if ($p -and $p.ProductName -like 'Apple Mobile Device Support*') {
                    $code = $_.PSChildName
                    $ip = Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Installer\UserData\S-1-5-18\Products\$code\InstallProperties" -ErrorAction SilentlyContinue
                    if ($ip -and $ip.LocalPackage -and (Test-Path -LiteralPath $ip.LocalPackage)) {
                        $candidates.Add([pscustomobject]@{ Path = [string]$ip.LocalPackage; Version = [string]$ip.DisplayVersion })
                    }
                }
            }
        }
    }
    foreach ($c in $candidates) {
        $fi = Get-Item -LiteralPath $c.Path -ErrorAction SilentlyContinue
        if ($null -eq $fi -or $fi.Length -lt 10485760) { continue }
        try {
            $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
                [System.Security.Cryptography.X509Certificates.X509Certificate]::CreateFromSignedFile($fi.FullName))
            if ($cert.Subject -notmatch 'Apple Inc\.') { continue }
            $ver = ($c.Version -replace '[^0-9.]', '').Trim('.')
            if ($ver.Length -eq 0) { $ver = 'unknown' }
            return [pscustomobject]@{ Path = $fi.FullName; Version = $ver }
        } catch { continue }
    }
    return $null
}

$scrcpySourceDir = Find-LocalScrcpyDir $ScrcpyDir
$ffmpegSourceExe = Find-LocalFfmpegExe $FfmpegPath
$appleDriverInfo = Find-LocalAppleDriverMsi $AppleDriverMsi
$scrcpyVersion = Read-ScrcpyVersion (Join-Path $scrcpySourceDir 'scrcpy.exe')
$ffmpegVersion = Read-FfmpegVersion $ffmpegSourceExe

$outDir = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# 1. 打包 scrcpy（整目录打包，包含 scrcpy.exe / scrcpy-server / adb.exe / 依赖 DLL）
$scrcpyZipName = "scrcpy-win64-$scrcpyVersion.zip"
$scrcpyZipPath = Join-Path $outDir $scrcpyZipName
if (Test-Path -LiteralPath $scrcpyZipPath) { Remove-Item -LiteralPath $scrcpyZipPath -Force }
Compress-Archive -Path (Join-Path $scrcpySourceDir '*') -DestinationPath $scrcpyZipPath -CompressionLevel Optimal
$scrcpyZip = Get-Item -LiteralPath $scrcpyZipPath
$scrcpySha = (Get-FileHash -LiteralPath $scrcpyZipPath -Algorithm SHA256).Hash.ToLowerInvariant()

# 2. 打包 ffmpeg（仅打包 ffmpeg.exe 及同目录可能存在的共享库 DLL，排除 ffplay/ffprobe 减小体积）
$ffmpegZipName = "ffmpeg-win64-$ffmpegVersion.zip"
$ffmpegZipPath = Join-Path $outDir $ffmpegZipName
if (Test-Path -LiteralPath $ffmpegZipPath) { Remove-Item -LiteralPath $ffmpegZipPath -Force }
$ffmpegDir = Split-Path -Parent $ffmpegSourceExe
$ffmpegFiles = New-Object System.Collections.Generic.List[string]
$ffmpegFiles.Add($ffmpegSourceExe)
Get-ChildItem -LiteralPath $ffmpegDir -Filter '*.dll' -ErrorAction SilentlyContinue | ForEach-Object {
    $ffmpegFiles.Add($_.FullName)
}
Compress-Archive -Path $ffmpegFiles.ToArray() -DestinationPath $ffmpegZipPath -CompressionLevel Optimal
$ffmpegZip = Get-Item -LiteralPath $ffmpegZipPath
$ffmpegSha = (Get-FileHash -LiteralPath $ffmpegZipPath -Algorithm SHA256).Hash.ToLowerInvariant()

# 3. 打包 Apple USB 驱动官方 MSI（如本机存在完整苹果签名 MSI）
$toolsMap = [ordered]@{
    scrcpy = [ordered]@{
        id = 'scrcpy'
        name = 'scrcpy'
        version = $scrcpyVersion
        size = $scrcpyZip.Length
        sha256 = $scrcpySha
        fileName = $scrcpyZipName
        downloadUrl = "/iris/tools/$scrcpyZipName"
        entry = 'scrcpy.exe'
    }
    ffmpeg = [ordered]@{
        id = 'ffmpeg'
        name = 'FFmpeg'
        version = $ffmpegVersion
        size = $ffmpegZip.Length
        sha256 = $ffmpegSha
        fileName = $ffmpegZipName
        downloadUrl = "/iris/tools/$ffmpegZipName"
        entry = 'ffmpeg.exe'
    }
}

$appleMsiName = ''
$appleMsiOutPath = ''
if ($null -ne $appleDriverInfo) {
    $appleVer = [string]$appleDriverInfo.Version
    $appleMsiName = "AppleMobileDeviceSupport64-$appleVer.msi"
    $appleMsiOutPath = Join-Path $outDir $appleMsiName
    Copy-Item -LiteralPath $appleDriverInfo.Path -Destination $appleMsiOutPath -Force
    $appleMsiFile = Get-Item -LiteralPath $appleMsiOutPath
    $appleMsiSha = (Get-FileHash -LiteralPath $appleMsiOutPath -Algorithm SHA256).Hash.ToLowerInvariant()
    $toolsMap['apple_mobile_device'] = [ordered]@{
        id = 'apple_mobile_device'
        name = 'Apple USB 驱动服务'
        version = $appleVer
        size = $appleMsiFile.Length
        sha256 = $appleMsiSha
        fileName = $appleMsiName
        downloadUrl = "/iris/tools/$appleMsiName"
        kind = 'msi'
    }
}

# 4. 生成统一 index.json
$index = [ordered]@{
    schemaVersion = 1
    tools = $toolsMap
} | ConvertTo-Json -Depth 5

$utf8NoBom = [Text.UTF8Encoding]::new($false)
$indexPath = Join-Path $outDir 'index.json'
[IO.File]::WriteAllText($indexPath, $index, $utf8NoBom)

Write-Host "Packaged tools directory: $outDir"
Write-Host "  scrcpy : $scrcpyZipName (v$scrcpyVersion, $([Math]::Round($scrcpyZip.Length / 1MB, 2)) MB, sha256=$scrcpySha)"
Write-Host "  ffmpeg : $ffmpegZipName (v$ffmpegVersion, $([Math]::Round($ffmpegZip.Length / 1MB, 2)) MB, sha256=$ffmpegSha)"
if ($appleMsiName.Length -gt 0) {
    Write-Host "  apple  : $appleMsiName (v$($appleDriverInfo.Version), $([Math]::Round((Get-Item $appleMsiOutPath).Length / 1MB, 2)) MB, sha256=$appleMsiSha)"
} else {
    Write-Host "  apple  : (未在本机找到完整苹果签名 MSI，可通过 -AppleDriverMsi 手动指定)"
}
Write-Host "  index  : $indexPath"

if ($PublishToZDrive) {
    $zTarget = 'Z:\iris\tools'
    New-Item -ItemType Directory -Force -Path $zTarget | Out-Null
    Copy-Item -LiteralPath $scrcpyZipPath -Destination (Join-Path $zTarget $scrcpyZipName) -Force
    Copy-Item -LiteralPath $ffmpegZipPath -Destination (Join-Path $zTarget $ffmpegZipName) -Force
    if ($appleMsiOutPath.Length -gt 0 -and (Test-Path -LiteralPath $appleMsiOutPath)) {
        Copy-Item -LiteralPath $appleMsiOutPath -Destination (Join-Path $zTarget $appleMsiName) -Force
    }
    Copy-Item -LiteralPath $indexPath -Destination (Join-Path $zTarget 'index.json') -Force
    Write-Host "Published to Z-drive: $zTarget"
} else {
    Write-Host "Copy the files in '$outDir' into 83 server's iris/tools/ (Z:\iris\tools\) and expose /iris/tools/ on 82 server."
}

<#
.SYNOPSIS
  一键构建冬夜圣诞桌景（WinterGlow）全栈工程：
  1. 运行前端单元测试与 Vite 生产构建
  2. 同步静态构建产物到 Windows 宿主 wwwroot
  3. 编译 .NET 8 原生 Windows 动态壁纸宿主程序 (Release x64)
#>
$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
$WebDir = Join-Path $RootDir 'web'
$HostDir = Join-Path $RootDir 'host\ChristmasWallpaperHost'
$HostWwwRoot = Join-Path $HostDir 'wwwroot'

Write-Host '[1/3] 正在运行前端测试并构建渲染引擎...' -ForegroundColor Cyan
Push-Location $WebDir
try {
    if (-not (Test-Path 'node_modules')) {
        npm install
        if ($LASTEXITCODE -ne 0) { throw 'npm install 失败' }
    }
    npm run test
    if ($LASTEXITCODE -ne 0) { throw '前端单元测试失败' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw '前端生产构建失败' }
}
finally {
    Pop-Location
}

Write-Host '[2/3] 正在同步前端构建产物至宿主 wwwroot...' -ForegroundColor Cyan
if (Test-Path $HostWwwRoot) {
    Remove-Item -Recurse -Force $HostWwwRoot
}
New-Item -ItemType Directory -Path $HostWwwRoot -Force | Out-Null
Copy-Item -Path (Join-Path $WebDir 'dist\*') -Destination $HostWwwRoot -Recurse -Force

Write-Host '[3/3] 正在编译 Windows 原生桌面壁纸宿主 (Release x64)...' -ForegroundColor Cyan
Push-Location $HostDir
try {
    dotnet build ChristmasWallpaperHost.csproj -c Release
    if ($LASTEXITCODE -ne 0) { throw 'dotnet build 编译失败' }
}
finally {
    Pop-Location
}

$ExePath = Join-Path $HostDir 'bin\Release\net8.0-windows\ChristmasWallpaperHost.exe'
Write-Host ''
Write-Host '✅ 全栈构建完成！' -ForegroundColor Green
Write-Host "独立壁纸程序路径: $ExePath" -ForegroundColor Yellow
Write-Host '提示: 直接双击运行即可嵌入 Windows 桌面底层；传入 --preview 参数可以独立窗口预览。' -ForegroundColor Gray

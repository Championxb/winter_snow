<#
.SYNOPSIS
  一键导出兼容 Wallpaper Engine 与 Lively Wallpaper 的纯净 Web 壁纸包
#>
$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
$WebDir = Join-Path $RootDir 'web'
$OutDir = Join-Path $RootDir 'dist\web-wallpaper-pack'

Write-Host '[1/3] 构建前端静态壁纸包...' -ForegroundColor Cyan
Push-Location $WebDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
}
finally {
    Pop-Location
}

Write-Host '[2/3] 打包至 dist\web-wallpaper-pack...' -ForegroundColor Cyan
if (Test-Path $OutDir) {
    Remove-Item -Recurse -Force $OutDir
}
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
Copy-Item -Path (Join-Path $WebDir 'dist\*') -Destination $OutDir -Recurse -Force

Write-Host '[3/3] 校验 Wallpaper Engine 与 Lively 清单 JSON...' -ForegroundColor Cyan
foreach ($manifest in @('project.json', 'LivelyInfo.json', 'LivelyProperties.json')) {
    $filePath = Join-Path $OutDir $manifest
    if (-not (Test-Path $filePath)) {
        throw "缺少壁纸清单文件: $manifest"
    }
    $null = Get-Content $filePath -Raw -Encoding UTF8 | ConvertFrom-Json
    Write-Host "  ✓ 校验通过: $manifest" -ForegroundColor Green
}

Write-Host ''
Write-Host "✅ 壁纸包导出完成: $OutDir" -ForegroundColor Green
Write-Host '  - Wallpaper Engine: 打开壁纸编辑器或“从文件打开”选择该目录下的 index.html / project.json' -ForegroundColor Gray
Write-Host '  - Lively Wallpaper: 直接将整个 web-wallpaper-pack 文件夹拖入 Lively 窗口即可' -ForegroundColor Gray

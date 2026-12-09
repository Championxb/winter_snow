<div align="center">

# ❄️ Winter Snow · 冬夜圣诞桌面伴侣（Windows 原生版）

**一款专为 Windows 10 / 11 打造的交互式冬夜圣诞动态壁纸与透明桌面伴侣**

采用 **.NET 8 + WebView2（x64 PerMonitorV2）** 原生轻量 Windows 宿主与内嵌 **TypeScript + Vite + Canvas 2D + Web Audio** 物理渲染引擎构建，仅保留 Windows 原生运行所需核心代码与精简资源，无多余第三方壁纸平台依赖。

![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20(x64)-0078D6?style=flat-square&logo=windows)
![Host](https://img.shields.io/badge/.NET-8.0%20%2B%20WebView2-512BD4?style=flat-square&logo=dotnet)
![Engine](https://img.shields.io/badge/Engine-TypeScript%20%2B%20Canvas%202D%20%2B%20Web%20Audio-3178C6?style=flat-square&logo=typescript)
![Privacy](https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E5%9C%B0%E7%A6%BB%E7%BA%BF-2EA043?style=flat-square)

<br />

![主运行效果：古堡雪峰广场与软件窗口积雪冰凌、圣诞树、彩灯、迷你铲雪车、驯鹿雪橇与烟花](docs/images/preview-hero.jpg)

</div>

> **本地零权限、纯离线隐私设计**：所有场景配置、彩灯装扮、手堆雪人与 25 天倒数日历开门进度均纯本地保存于 `%AppData%\WinterGlowChristmasWallpaper\`，无任何联网上报或遥测数据，不影响日常使用其他 Windows 软件。

---

## 📸 运行效果图

### 1. 深色毛玻璃控制中心 & 25 天木屋圣诞倒数日历

点击右下角悬浮胶囊、系统托盘圣诞树图标，或按下全局快捷键 `Ctrl + Alt + C`，即可唤出独立暖金毛玻璃控制中心窗体，自由切换场景、调节 7 项冬夜环境音效，并在桌面挂出可逐日解锁掉落物理惊喜的 **25 天木屋倒数日历**。

![控制中心与 25 天木屋倒数日历](docs/images/preview-control-center.jpg)

### 2. 自由装扮工坊 & 6 类自主 AI 圣诞伙伴团

在「装饰」面板中可自由增减 **雪人、小企鹅、驯鹿、北极熊、圣诞小精灵、姜饼人** 6 类自主互动伙伴，并自由摆放圣诞树、手堆雪人、拖拽挂彩灯、挂饰件与装扮真实 Windows 软件窗口。

![装饰工坊与圣诞伙伴团](docs/images/preview-decorate-panel.jpg)

### 3. 四套精选冬夜实景壁纸一览

除支持透明置顶穿透模式外，内置 4 套不同氛围的高清冬夜圣诞实景（均融合实时极光、飘雪景深、暖光氛围与视差交互），并支持一键设为 Windows 系统桌面壁纸：

| 🏰 古堡雪峰广场 (`alpine-castle-square`) | 🏘️ 中世纪圣诞雪街 (`medieval-snow-street`) |
| :---: | :---: |
| ![古堡雪峰广场](docs/images/preview-hero.jpg) | ![中世纪圣诞雪街](docs/images/preview-medieval-street.jpg) |
| **🌌 极夜琉璃山城 (`native-ab-glass-valley`)** | **✨ 星月金路圣诞谷 (`native-golden-valley`)** |
| ![极夜琉璃山城](docs/images/preview-aurora-valley.jpg) | ![星月金路圣诞谷](docs/images/preview-golden-valley.jpg) |

---

## ✨ 核心特性

1. **Windows 双运行模式 + 多显示器联动**
   - **桌面底层动态壁纸模式（WorkerW）**：通过 Win32 `WorkerW` 无缝嵌入 Windows 桌面底层，并在高 DPI 缩放屏（125%/150%）下保持像素级精准交互。
   - **透明置顶穿透伴侣模式（Overlay）**：基于 DWM 真 Alpha 透明与 `WS_EX_TRANSPARENT` 鼠标穿透，三层景深雪花直接飘过浏览器、编辑器与文件资源管理器前方，下方软件 **100% 正常可点**。
   - **空闲屏保与全屏省电**：支持离开电脑 `1~15` 分钟自动启动冬季屏保，以及全屏游戏/观影时自动暂停渲染省电。
   - **多显示器独立渲染 & 跨屏接力**：支持所有屏幕独立渲染与全局鼠标视差同步，铲雪车、驯鹿雪橇与流星可无缝跨屏飞越。

2. **真实 Windows 软件窗口 & 桌面图标物理积雪与晶莹冰凌**
   - 原生宿主实时追踪非最大化 Windows 软件窗口、文件资源管理器（`CabinetWClass`）顶边及桌面图标，自动进行 Z-order 遮挡剔除与窗口右上角控制按钮保护避让。
   - 雪花会在窗口顶边逐渐堆起圆润雪帽、底边生长晶莹冰凌；**关闭或最小化窗口时，整条积雪与冰凌立即碎裂并随重力坠落汇入底雪**；左右晃动窗口可瞬间抖落积雪。

3. **底部实时积雪高度图 + 定时/手动圣诞红迷你铲雪车**
   - 底部雪层（`SnowHeightmap`）随飘雪持续自然增厚，支持定时自动巡航或手动一键召唤迷你铲雪车。
   - 铲雪车支持自定义巡航周期与行进速度，实时切削雪层、推起翻涌雪浪与飞雪粒子；靠近雪人或圣诞伙伴时触发避让、跳跃等趣味物理互动。

4. **6 类自主 AI 圣诞伙伴团（Christmas Companions）**
   - 包含 **活雪人、小企鹅、驯鹿、北极熊、圣诞小精灵、姜饼人** 6 类角色（每类支持 `0~5` 只自由增减）。
   - 拥有丰富自主行为状态机：雪地漫步、滚雪球、互相打雪仗、搭梯爬上低窗底边、堆雪人、打招呼、跳舞、分享礼物、仰望圣诞树、打盹与避让铲雪车，并支持鼠标直接抓取拖拽放置到软件窗口雪顶。

5. **逐球手工堆雪人 & 个性化外观基因**
   - 杜绝一键克隆：在底部雪地或软件窗口顶部按住拖动滚出不同大小的单个雪球，逐层叠放 2 球或 3 球成型。
   - 每只雪人具备独特外观基因（体型、帽子、围巾花纹、纽扣材质、表情、手持道具与自然微错位）；点击圣诞树还可摇落树枝，亲手拖拽装为雪人的左右手臂，亦支持开启「原地不走动」锁定。

6. **5 种物理圣诞彩灯、窗口圣诞彩条 & 钟摆挂饰**
   - 内置 **经典复古 C9 大灯泡 / 仙女细灯串 / 冰柱垂帘灯 / 松枝暖光带 / 暖白圆球灯** 5 种灯型、6 套配色（含自定义取色器）与 4 种动画效果（柔和常亮 / 星光闪烁 / 跑马追逐 / 波浪流光）。
   - 支持自由拖拽拉出 Verlet 物理垂坠灯串、一键挂满屏幕顶边、自动跟随可见软件窗口标题栏，以及为软件窗口挂载圣诞彩条、边角铃铛、花环、圣诞袜、彩球、拐杖糖、礼物盒与冰晶星等物理挂饰。

7. **可拖拽装扮圣诞树 & 25 天木屋倒数日历**
   - 支持在桌面摆放多棵 S / M / L 尺寸的圣诞树，自由切换灯光模式与彩球、丝绒蝴蝶结、拐杖糖、姜饼人、金铃铛、树顶星及树底礼物盒。
   - **25 天降临节木屋倒数日历**：挂出后每日解锁对应木门（亦提供一键体验解锁），点击开门掉落物理实体小惊喜，24 日平安夜与 25 日圣诞节还将触发驯鹿雪橇与绚丽烟花庆典。

8. **7 项场景感知程序化冬夜音效（Web Audio）**
   - 无需外部音频素材，纯 Web Audio 实时合成 **冬夜风声、圣诞铃铛、松树摇曳、麋鹿雪橇、踏雪碎冰、雪球投掷、节日烟花彩蛋** 7 路独立音效，支持逐项开关与总音量调节。

---

## 🏗️ 项目架构与目录结构

```text
winter_snow/
├── host/
│   └── ChristmasWallpaperHost/       # Windows 原生轻量宿主 (.NET 8 WinForms + WebView2, x64 PerMonitorV2)
│       ├── Program.cs                # 单实例启动入口（支持 --preview 独立窗口调试）
│       ├── Core/                     # 壁纸管理、独立控制面板窗体、系统托盘、窗口特效叠加层、本地配置存储
│       └── Native/                   # WorkerW 桌面嵌入、窗口边界/桌面图标追踪、全局鼠标钩子、全屏检测
├── web/                              # WebView2 内嵌前端物理渲染引擎 (Vite + TypeScript + Canvas 2D + Web Audio)
│   ├── public/                       # 精简静态资源（仅保留 4 套活跃场景所需壁纸与分层遮挡/前景图）
│   │   ├── wallpapers/               # 4 套高清冬夜场景壁纸
│   │   └── layers/                   # 多层视差前景与深度遮挡层
│   └── src/
│       ├── engine/                   # SceneManager、Wallpapers 目录、本地状态持久化
│       ├── systems/                  # 飘雪物理、高度图、铲雪车、雪人、圣诞伙伴、圣诞树、彩灯挂饰、窗口装饰、倒数日历、烟花雪橇等
│       ├── audio/                    # Web Audio 7 路场景感知程序化冬夜音效引擎
│       ├── bridge/                   # Windows WebView2 原生通信桥接层 (HostBridge)
│       ├── ui/                       # 深色毛玻璃控制中心与右下角悬浮快捷胶囊
│       └── __tests__/                # Vitest 物理与交互单元测试
├── scripts/
│   └── build-all.ps1                 # 一键测试 + 构建内嵌前端 + 同步 wwwroot + 编译 .NET 8 Release 宿主
└── docs/
    └── images/                       # README 运行效果图
```

---

## 🚀 快速构建与运行（Windows）

### 环境要求

- **操作系统**：Windows 10 / 11 (x64)
- **构建工具**：[Node.js 18+](https://nodejs.org/)、[.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- **运行环境**：Microsoft Edge WebView2 Runtime（Windows 11 默认自带）

### 一键全栈构建

在仓库根目录打开 PowerShell 执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-all.ps1
```

该脚本会自动完成：
1. 前端单元测试（Vitest）与 TypeScript / Vite 生产构建
2. 同步前端渲染产物到 `host\ChristmasWallpaperHost\wwwroot`
3. 编译 `.NET 8` Windows 原生宿主程序（Release x64）

### 运行方式

- **正常桌面运行（嵌入桌面底层 / 透明伴侣模式）**：
  ```powershell
  .\host\ChristmasWallpaperHost\bin\Release\net8.0-windows\ChristmasWallpaperHost.exe
  ```
- **独立窗口调试模式（不嵌入桌面底层）**：
  ```powershell
  .\host\ChristmasWallpaperHost\bin\Release\net8.0-windows\ChristmasWallpaperHost.exe --preview
  ```

### 前端开发与测试命令

```powershell
cd web
npm install
npm run typecheck   # TypeScript 静态类型检查
npm run test        # 运行 Vitest 物理与交互单元测试
npm run build       # 类型检查并执行 Vite 生产构建
```

---

## ⌨️ 常用快捷键与交互指南

| 操作 | 效果 |
| :--- | :--- |
| **`Ctrl + Alt + C`** | 全局热键：一键呼出 / 收起暖金毛玻璃控制中心 |
| **`Esc`** | 退出装扮编辑模式，立即恢复桌面鼠标穿透 |
| **单击系统托盘圣诞树图标** | 打开控制中心，或右键菜单切换运行模式、快捷清雪、开机自启等 |
| **左右快速晃动软件窗口** | 瞬间抖落该窗口顶部的积雪与底边冰凌 |
| **关闭 / 最小化积雪窗口** | 窗口顶部整条积雪碎裂成雪团与断冰，重力坠落融入底雪 |
| **点击圣诞树** | 摇曳树枝并掉落可用于装饰雪人手臂的松枝 |
| **右键已摆放元素 / 倒数日历** | 快捷编辑、拖拽移动或收起对应装扮 |

---

## 📄 开源说明

本项目仅供学习、Windows 桌面美化与个人兴趣交流使用。欢迎 Star ⭐ 与提交 Issue / PR！

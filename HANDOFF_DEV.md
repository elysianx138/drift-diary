# 《浮岛记 · Drift Diary》游戏开发接手文档（HANDOFF_DEV）

> **用途**：供新对话直接接手后续游戏研发（v1.3+ 迭代、手机端手感精修、Web / Android 双端出包）。  
> **开新对话时直接发一句话即可接手**：`请先阅读 HANDOFF_DEV.md，我们继续开发《浮岛记》。`

---

## 1. 项目概览与技术栈
- **项目名称**：《浮岛记 · Drift Diary》（治愈系 3D 微缩浮岛建造与慢生活手账游戏）
- **工作目录**：`c:\Users\shiko\Desktop\月光小镇`（Git 分支：`master`，最新代码提交：`43c66df`）
- **核心技术栈**：`Three.js ^0.187.0` + `postprocessing ^6.39.6` + `n8ao ^2.1.0` + `TypeScript ^7.0.2` + `Vite ^8.3.8`
- **移动端封装**：`Capacitor 6`（`@capacitor/core@6`, `@capacitor/android@6`, `@capacitor/cli@6`，配置文件 `capacitor.config.json`）
- **架构特点**：100% 纯前端、零后端服务器，存档存 `localStorage`，串门通过 Base64 URL 分享码（`FD-...` / `#share=...`）。
- **已上线/提审平台**：
  - **itch.io（Web 版，英文默认）**：`https://elysianx1f.itch.io/drift-diary`
  - **TapTap（Android APK 试玩，中文默认）**：包名 `com.driftdiary.island`，当前提审版本 `1.2.0`（`versionCode: 120`）

---

## 2. 核心目录与关键文件速查
```text
c:\Users\shiko\Desktop\月光小镇\
├── index.html                  # 主页面 DOM（含 #rotate-overlay 横屏引导、#mob-right-rail 右侧拇指柱、暗房/手账/漂流瓶弹窗）
├── capacitor.config.json       # Capacitor 6 配置（appId: com.driftdiary.island, webDir: dist）
├── public/
│   ├── audio/                  # 全部真实游戏音效与环境白噪音（waves.mp3, cat.mp3, ts-place-*.wav, marimba, piano 等）
│   └── ui/                     # 手绘 UI 素材（cat-mascot.jpg, emblem-drift.jpg, card-sakura.jpg, card-star.jpg, stamps 等）
├── src/
│   ├── core/
│   │   ├── audio.ts            # 音频引擎（直接驱动 HTMLAudioElement.volume，绕过 itch.io CDN CORS 静音坑）
│   │   └── i18n.ts             # 完整中英双语系统（*.itch.io 默认英文，其余按浏览器语言自动识别，0 CJK 泄漏）
│   ├── game/
│   │   ├── game.ts             # 游戏主循环、工具状态、相机控制、交互逻辑
│   │   ├── entities.ts         # 树木、花丛、水景、路灯、游乐设施、地标与 NPC 互动锚点
│   │   ├── share.ts            # 岛屿分享码、拍立得暗房渲染引擎、精选示范岛《芝麻的海风浮岛》
│   │   └── save.ts             # 本地存档序列化
│   ├── town/
│   │   ├── building.ts         # 程序化房块建筑生成器（BLOCK_COLORS 0~9、门窗、屋顶、商铺、民居）
│   │   └── blocks.ts           # 房块网格与堆叠逻辑
│   ├── world/
│   │   ├── island.ts           # 半径 32m 的初始岛屿生成与植被散布
│   │   ├── land.ts / terrain.ts / water.ts / roads.ts / fx.ts
│   └── ui/
│       ├── toolbar.ts          # 底部建造栏 + 8 个分层抽屉（含手机端 .shelf-mob-head 返回栏与右侧拇指柱绑定）
│       ├── ui.ts               # 天象/音效/罗盘/拍照/漂流瓶等主 UI 绑定
│       ├── chirper.ts          # 「芝麻猫报」动态与活动公告板
│       └── nameplate.ts        # 岛屿名片、NPC 心意柜、四季邮戳册
├── src/style.css               # 全站样式（文件末尾 @media (max-height: 540px) and (max-width: 1024px) 为手机横屏专属 HUD）
├── android/                    # Capacitor 6 原生安卓工程（MainActivity.java 含强制横屏、沉浸全屏、常亮、免手势播音）
└── release/                    # 发包产物（drift-diary-web-v1.2.zip, drift-diary-taptap-v1.2.0.apk, taptap-kit/, itch-media/）
```

---

## 3. 当前版本（v1.2.0）已完成与待同步项

### 已完成（稳定且已验收）
1. **原生双语零泄漏**：中/英文完整切换，英文模式经 23 屏活 DOM 自动化巡检 `0` 汉字泄漏。
2. **手机横屏「左右双翼 + 单层原位展开」HUD**（提交 `bc3375d`）：
   - 底部 100% 留空；左侧竖排保留全套手绘 SVG 图标；点进任一大类后左侧原位替换为 `‹ 返回 + 分组标签 + 双列手绘卡片`（绝不双层堆叠）；右侧悬浮 `撤销 / 重做 / 擦除` 拇指柱。
   - 桌面端（`1280×720+`）100% 保持原样。
3. **示范岛全面重做**（提交 `e250450`）：`src/game/share.ts` 中的《芝麻的海风浮岛》已升级为完整 32m 阶梯海滨小镇（东北风车樱花花丘、东海角礁石灯塔与木栈道、中轴石砌运河、西北秘境温泉古塔竹林、南岸沙滩与海边电车）。
4. **Capacitor 6 Android 工程**（提交 `7c830b7`）：已配好 `sensorLandscape` 强制横屏、刘海屏边到边沉浸全屏、常亮不息屏、25 年正式签名证书，通过 `apksigner`（V1+V2）与 `aapt2` 校验（`targetSdkVersion 34`）。
5. **移动端全 8 屏视觉巡检与精修**（提交 `bb24ce6` & `43c66df`，双端包均已同步重打）：
   - 全局隐藏移动端灰色滚动条；猫报居中半透明磨砂并修复顶部裁切；互动对话 `.toast` 沉底贴边；右下角拇指柱新增「移动/选择 ✥」快捷钮；拍立得相机、暗房工坊、浮岛手账、海边漂流瓶与天象菜单全部完成手机横屏适配。

---

## 4. 后续研发路线图（v1.3+）

### 一、v1.3 移动端 UI 与排版精修（用户已明确指定，优先落地）
1. **所有弹窗统一改为半透明通透毛玻璃风**：猫报、海边漂流瓶、浮岛手账、暗房成片工坊等弹窗去掉“实心厚重底板”，改为轻盈半透明磨砂背景，让背后 3D 浮岛氛围隐约透出。
2. **海边漂流瓶（`.bottle-modal-box`）改为「左固定 + 右横滑」**：左侧「寄出浮岛 / 凭票拜访」固定不动，右侧「精选漂流展厅」改为**左右横向滑动卡片画廊**（取消上下滚动，适配横屏手感）。
3. **文字偏多界面借鉴《皇帝成长计划2》横屏排版**：采用「左侧固定导航/操作栏 + 右侧横向卡片/分页切换」结构，彻底减少手机横屏里的竖向长列表滚动。
4. **手机端真机实测与操作手感精修**：排查真机安卓/iOS 横屏下的触控建房精度、双指缩放防误触、渲染帧率与发烫优化。

### 二、v1.3+ 核心玩法扩容（来自小红书首批真实玩家高意愿反馈）
小红书首发仅 8 分钟即收到真实玩家强烈反馈（甚至主动表示*“要充钱也没关系，就是喜欢住在海边的感觉”*）：

1. **P1 · 小人实景漫步 / 第一人称（或贴地第三人称）上岛体验**
   - 玩家核心呼声：*“想变成一个小人在岛上走来走去，感受海风”*。
   - 可设计「登岛漫步」模式：点击进入小人跟随视角（左摇杆移动/点击地面行走 + 右滑环视），能在自己亲手盖的街巷、樱花林、海边栈道里真实穿行看风景。
2. **P1 · 室内空间 / 进屋添置家具（长期商业化/留存核心）**
   - 玩家核心呼声：*“如果可以住进去、有家具添置就更好啦”*。
   - 可探索点击海边小屋「进入室内」：独立温馨海景房间（窗外实时映射当前季节天气与海面），自由摆放床、地毯、书桌、壁炉、猫窝、绿植等手绘家具。
3. **P1 · 岛上活物生态扩容（猫猫、小狗与小小居民）**
   - 玩家核心呼声：*“喜欢小人，还有狗狗猫咪，很多小小的人”*。
   - 增加在岛上自由溜达、打盹、追蝴蝶的小狗与多花色猫咪，以及更多会在咖啡馆/长椅/海边互动的小小居民。

---

## 5. 构建与双端出包手册（避坑必看！）

### A. 本地开发与 Web 构建
```powershell
npm run dev       # 本地预览 (http://127.0.0.1:5173)
npm run build     # TypeScript 类型检查 + Vite 8 生产构建 -> dist/
```

### B. itch.io Web ZIP 打包（⚠️ 严禁用 PowerShell `Compress-Archive`！）
PowerShell 的 `Compress-Archive` 会写入 Windows `\` 反斜杠，导致 itch.io Linux CDN 上所有子目录资源 404！**必须用 Python `zipfile` 强制 POSIX `/` 路径**：
```powershell
python -c "import os, zipfile; dist=r'c:\Users\shiko\Desktop\月光小镇\dist'; out=r'c:\Users\shiko\Desktop\月光小镇\release\drift-diary-web-v1.2.zip'; z=zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED); [z.write(os.path.join(r,f), os.path.relpath(os.path.join(r,f), dist).replace('\\\\','/')) for r,_,fs in os.walk(dist) for f in fs]; z.close(); print('OK')"
```

### C. TapTap Android 正式签名 APK 构建
- **本机环境**：
  - `JAVA_HOME = E:\develop\jdk`（Java 19.0.2，适配 Capacitor 6 / Gradle 8.2.1）
  - `ANDROID_HOME = E:\develop\android-sdk`（已装 `platforms;android-34`, `build-tools;34.0.0`, `platform-tools`）
  - `android/gradle.properties` 已写入 `android.overridePathCheck=true`（兼容中文目录名 `月光小镇`）
  - **正式签名证书**：`android/drift-diary-release.keystore`（已加入 `.gitignore`，**切勿删除或丢失**，TapTap 后续更新必须使用同一证书！alias: `driftdiary`）
- **出包命令**（发新版本前记得递增 `android/app/build.gradle` 里的 `versionCode` 与 `versionName`）：
```powershell
npm run build
npx cap copy android
Set-Location "c:\Users\shiko\Desktop\月光小镇\android"
$env:JAVA_HOME = "E:\develop\jdk"
$env:ANDROID_HOME = "E:\develop\android-sdk"
$env:ANDROID_SDK_ROOT = "E:\develop\android-sdk"
$env:GRADLE_OPTS = "-Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort=7897 -Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=7897"
.\gradlew.bat assembleRelease
# 产物位置：android\app\build\outputs\apk\release\app-release.apk
# 签名验证：& "E:\develop\android-sdk\build-tools\34.0.0\apksigner.bat" verify --verbose <apk路径>
```

---

## 6. 研发协作约定与硬性红线
1. **先讨论方案，再动手写代码**：重大玩法、UI 布局或视觉改版前，必须先对齐设计方案与参考标杆，绝不自作主张盲目开工或图省事敷衍。
2. **改完必须视觉/功能实测**：任何 UI 或 3D 改动完成后，必须用 Playwright 在真实目标分辨率（手机横屏 `740×320` + 桌面 `1280×720`）下实拍并人工查看截图确认无回归。
3. **保留手绘灵魂 & 零多余操作层**：手机端严禁砍掉可爱手绘 SVG 图标，严禁增加额外的「进入建造模式」门槛按钮；桌面端零破坏。
4. **双语同步**：所有新增 UI 文案必须使用 `tr('中文', 'English')`，确保英文模式 `0` 汉字泄漏。
5. **安全与 Git 规范**：仅执行本地 `git commit`，**严禁擅自 `git push`**；绝不提交 `*.keystore` 私钥；Web3Forms Key（`73641c1e-ad9c-436a-a761-da125be4dafa`）仅限游戏内意见反馈箱使用。

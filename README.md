# 研词打卡 · 考研英语 SM-2 记忆曲线背词手机 App

专为中国考研英语（英语一 / 英语二）打造的移动端背单词 App，整合完整大纲词库、近 10 年高频重点词义精注、每日四选一挑战与动态 SM-2 遗忘曲线打卡系统，基于 **Capacitor** 架构支持直接打包为 **Android APK** 与 **iOS App** 离线安装。

---

## 核心特性

1. **完整中国考研英语大纲词库（6,603 词）**
   - 整合 2027 考研英语红宝书全量词库（必考词 / 大纲基础词 / 拔高拓展词）与 3,967 组高频考研词组搭配。
   - **近 10 年（2017–2026）考研重点词义专项标注（546 词）**：其中包含 **145 个必考熟词僻义**（如 `address` 处理/解决、`yield` 产出/屈服、`compromise` 危及/损害、`champion` 拥护、`project` 预测等），高亮标注重点考义、近 10 年高频真题年份、避坑技巧与同义替换。
   - 100% 离线打包在 App 内置资源中，无需联网即可流畅背词与检索。

2. **每日选择题挑战模式**
   - 支持 **英选汉**、**汉选英** 与 **智能混合** 三种题型。
   - 智能同词性、同难度分层抽取高仿真干扰项，避免靠词性或字数蒙对。
   - **错题当日即时回炉**：答错或点击“不认识”后立即展开近 10 年重点词义解析卡，并将该词重新排入本轮队列后方强制巩固，确保当天搞懂再打卡。

3. **动态 SM-2 记忆曲线打卡安排**
   - 自动记录每道题的**正误、反应耗时与是否看提示**，动态映射记忆质量分 `q (1~5)`。
   - 依据标准 SuperMemo SM-2 算法实时更新每个单词的**易度因子 (EF)** 与**下次复习间隔天数**（答错重置次日必复现，秒答则指数级拉长间隔）。
   - 主页提供**未来 7 天 SM-2 记忆曲线复习负荷柱状图**，以及**月度打卡日历**、连续打卡天数统计和 JSON 一键备份/恢复。

---

## 三种运行与打包方式

### 方式一：零环境依赖立即在电脑 / 手机预览（推荐先体验）
双击项目根目录的 `start_preview.bat`，或在终端运行：
```powershell
python scripts/preview_server.py
```
- 电脑打开 `http://127.0.0.1:8080` 即可体验移动端界面。
- 手机连接同一 Wi-Fi 打开控制台显示的局域网地址，即可在手机上直接体验（也可在手机浏览器点击「添加到主屏幕」作为独立离线 App 使用）。

### 方式二：GitHub Actions 云端一键生成 Android APK（无需本机安装 Android Studio）
项目已内置 `.github/workflows/build-android-apk.yml`：
1. 将本 `kaoyan-vocab-app` 目录推送至任意 GitHub 仓库。
2. 在 GitHub 仓库页面点击 **Actions → Build Android APK → Run workflow**。
3. 等待约 3 分钟构建完成后，在 **Artifacts** 区域直接下载 `kaoyan-vocab-android-apk` 压缩包，解压得到 `app-debug.apk`，传到安卓手机即可直接安装！

### 方式三：本地打包 Android APK / iOS IPA
在安装好 Node.js 18+ 以及 Android Studio（打 APK）或 macOS Xcode（打 IPA）的电脑上运行：

```bash
# 1. 安装 Capacitor 依赖
npm install

# 2. 打包 Android APK
npx cap add android
npx cap sync android
# 方式 A：在 Android Studio 中打开并 Build -> Generate Signed Bundle / APK
npx cap open android
# 方式 B：命令行直接产出 Debug APK（位于 android/app/build/outputs/apk/debug/app-debug.apk）
cd android && ./gradlew assembleDebug

# 3. 打包 iOS App（需 macOS + Xcode）
npx cap add ios
npx cap sync ios
npx cap open ios
```

---

## 项目目录结构

```text
kaoyan-vocab-app/
├── www/                         # App 前端与离线资源（Capacitor webDir）
│   ├── index.html               # 移动端主页面
│   ├── manifest.json            # PWA 配置
│   ├── sw.js                    # 离线缓存 Service Worker
│   ├── css/style.css            # 移动端样式（含浅色/深色护眼主题）
│   ├── js/
│   │   ├── sm2.js               # SM-2 动态记忆曲线算法引擎
│   │   ├── storage.js           # 本地存储、连续打卡与备份导入导出
│   │   ├── quiz.js              # 同词性高仿真四选一题目生成器
│   │   └── app.js               # 页面交互、挑战流程、词库搜索与日历
│   ├── data/
│   │   ├── kaoyan_words.json    # 6,603 词完整考研词库（含近10年重点标注）
│   │   └── kaoyan_meta.json     # 词库统计元信息
│   └── assets/icon.svg          # App 图标
├── scripts/
│   ├── fetch_kaoyan_data.py     # 开源考研词库拉取脚本
│   ├── kaoyan_10y_annotations.py# 近 10 年高频重点词义 & 熟词僻义标注库
│   ├── build_dataset.py         # 词库清洗、规范化与融合构建脚本
│   └── preview_server.py        # 局域网手机真机预览服务
├── .github/workflows/
│   └── build-android-apk.yml    # GitHub Actions 自动编译 Android APK
├── capacitor.config.json        # Capacitor Android/iOS 原生壳配置
├── package.json                 # Capacitor 依赖与构建脚本
└── start_preview.bat            # Windows 一键启动预览
```

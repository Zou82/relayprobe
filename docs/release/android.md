# RelayProbe Android

Android 应用 ID 为 `com.relayprobe.desktop`。最低安装版本为 Android 8.1（API 27），同时需要 Android System WebView 111 或更新版本。启动时会检查当前系统启用的 WebView。

## 构建

准备 Node.js 24、JDK 21、Android SDK（API 36 和 37）、NDK 27.1.12297006 和 Rust stable。设置 `JAVA_HOME`、`ANDROID_HOME` 和 `NDK_HOME`。Windows 上的 Tauri CLI 需要开发者模式以创建符号链接。建议使用纯英文路径检出仓库，或将 `CARGO_TARGET_DIR` 指向纯英文路径。若仓库和 Cargo 缓存在不同盘符，可在本地 Gradle 用户配置中设置 `kotlin.incremental=false`。

```powershell
rustup target add aarch64-linux-android x86_64-linux-android
npm ci
npm run android:debug
npm run android:build
```

调试 APK 可通过 `adb install -r <APK>` 安装，输出在 `apps/desktop/src-tauri/gen/android/app/build/outputs/apk`。`arm64` 适用于多数手机，`x86_64` 适用于对应模拟器。发布 APK 需要发布签名。生成工程已纳入仓库，构建前无需再次执行 `tauri android init`。

GitHub Actions 的 **Android APK** 工作流会构建调试 APK。也可对已安装调试 APK 的测试设备运行 `scripts/windows-smoke.mjs`，环境变量 `RELAYPROBE_ANDROID_SERIAL` 指定设备序列号，`RELAYPROBE_ADB` 可指定 `adb` 路径。

## 端侧行为

- 指纹使用随包附带的同版参考库和检测器，按需加载，第二轮仍需单独确认。
- 鹈鹕题沿用固定提示词，展示 API 状态、SVG 提取、安全预览及源码。
- 计费核验沿用三档输入、本地分词估算、费率与实扣对账；手机从系统文件选择器导入 CSV。
- 端点与历史保存在应用私有存储，Android Keystore 加密 API Key，JSON、Markdown 和源码通过系统文件选择器保存。
- 发送前需要确认；应用退到后台会取消进行中的测试，回到前台后由用户重新确认发送。

## 已验证的设备

- Android 14 x86_64 模拟器，WebView 113。通过模型指纹流式响应、鹈鹕预览、三档计费、系统 CSV 导入、JSON 与 Markdown 导出及后台取消测试。
- 小米 6，Android 8.1、WebView 69。验证 ARM64 APK 安装及 WebView 升级提示。旧 WebView 上无法进行功能验收。

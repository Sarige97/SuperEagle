# SuperEagle

把图、链接和笔记收进词条，从一个关键词出发探索设计灵感。比如从斑马的条纹想到闪电，再从触电的漫画表现想到骷髅和骑士。

[下载 Windows 完整包](https://github.com/Sarige97/SuperEagle/releases/latest/download/SuperEagle-Windows-x64-Offline.zip)，完整解压后双击 `SuperEagle.exe`。也可以在 [最新发布页](https://github.com/Sarige97/SuperEagle/releases/latest) 下载轻量包或独立的 `SuperEagle.html` 试用本地功能。详见 [使用说明](使用说明.txt)。

## 帮我找关联

1. 打开「设置 → API 设置」，粘贴一次 OpenCode Go Key，点「保存配置」。向量模型预设为 Qwen3 Embedding 8B，语言模型从 Go 公开列表中优先选 DeepSeek V4.1 Flash，未匹配时可手选。两个模型共用本机保存的 Go 密钥，只访问 Go 的预设接口。Go 的聊天接口可能限制非编程客户端，详见 [接入说明](https://opencode.ai/docs/console/go/)。也可切换到「自定义」配置兼容服务。
2. 保存新词，点右侧「帮我找关联」。也可以勾选「保存新词后自动打开候选关联」。打开面板不会直接分析。既有词条也能重新分析。
3. 选择本地推荐，或确认使用模型。应用根据余弦相似度选取最多 32 个未关联且未忽略的词，再让语言模型筛选并建议连线文字。结果按相似度降序排列，分数不代表正确概率。
4. 修改连线名称并勾选想保留的结果，一次添加。取消不会写入任何新连线。网络请求失败时，新词和已有资料都会保留。

## 使用与数据

- Windows x64 完整包解压后打开 `SuperEagle.exe`。优先使用系统的 WebView2，缺少时从同目录加载固定版。轻量包只用系统 WebView2。
- 桌面数据在 `%LOCALAPPDATA%\com.amazingbrainstorm.desktop`，主文件为 `library.json`，上一版为 `library.previous.json`。Rust 校验文档和修订号，以文件锁防止多窗口互相覆盖。不要在运行时编辑数据文件。
- 网页版使用 IndexedDB。首次升级会读取旧版记录，另存 v2。浏览器对本地文件的存储隔离方式不同，建议先在原浏览器中导出旧版 JSON，然后在新应用里导入。导入经过校验、预览和确认，按整库替换。
- 词库中的图片和附件以原始字节的 Base64 形式存储。当前桌面版每次写入整份词库，建议在扩大图片库前验证保存时间与内存占用。千词测试使用共享的示例图，并未载入千份大图。
- 桌面版使用 [Windows 凭据管理器](https://learn.microsoft.com/windows/win32/api/wincred/ns-wincred-credentialw) 保存密钥，限当前电脑、当前 Windows 账户。Go 与自定义分开保存，密钥不进词库、网页存储、备份或源码。应用只显示保存状态。留空沿用当前密钥，要移除请点击「清除密钥」。自定义密钥绑定保存时的完整地址，地址变化须重新确认。网页预览不接收密钥。
- 模型只接收文字。获取列表不会发送词库。向量化通过 [OpenCode Go 的 Embeddings 接口](https://opencode.ai/docs/console/go/#embedding-models) 或兼容接口调用，确认后每批最多提交 32 个词名及标签。AI 联想只补齐缺失或失效的候选向量，随后向语言模型提交当前词和候选词的名称、标签、候选编号与相似度。两种模型均不接收笔记、原图、缩略图、文件或手动连线。服务商的计费和留存政策适用。
- Go 对话按 [官方会话要求](https://opencode.ai/docs/console/harnesses/) 使用 SuperEagle 自身的客户端标识，并为每次打开的关联窗口生成一个随机会话 ID。重试沿用同一 ID，关闭窗口后即丢弃。该 ID 不含词名和账号信息，向量、自定义及模型列表请求均不附带。失败提示仅展示本地分类与 HTTP 状态，不把原始响应写入日志或界面。
- 修改词名或标签后，相关旧向量停止匹配。模型身份由提供方、地址和模型名共同决定。索引在本机 WebView2 的 IndexedDB 中，完整重建成功后才替换。原始资料可再次向量化。现阶段只做 PC 本地端，设备间可用备份文件手动迁移。

## 开发

前端入口在 `src/shell.html`。脚本由 `build.cjs` 按依赖顺序拼入页面，Vue 和 TypeScript 负责画布渲染及布局，原生 JavaScript 管理词库、资料和设置。Rust/Tauri 入口为 `src-tauri/src/main.rs`。页面不使用外部 CDN。

在有 Node.js、npm 和 Chrome 的开发电脑运行以下命令。

```powershell
npm ci
npm run build
npm run typecheck
npm test
npm run test:scale
```

打包需要 PowerShell 7、Rust MSVC x64、Visual Studio C++ Build Tools、Windows SDK。第一次构建会下载 Cargo 依赖，脚本使用独立构建目录。已有缓存时可以追加 `-Offline`。

```powershell
pwsh -NoProfile -File scripts/package.ps1 -LightOnly -RunTests
```

制作离线包时，去掉 `-LightOnly`，用 `-RuntimeDir` 指定 [WebView2 固定版 x64](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution#the-fixed-version-runtime-distribution-mode) 解压后包含 `msedgewebview2.exe` 的目录。用 `-NoticesDir` 指定包含 `WebView2-Notice.txt`、`WebView2-License-zh-cn.html`、`WebView2-License-en-us.html` 的目录。脚本会检查签名和所需文件。运行库随包静态分发，维护时应更新版本，分发前请核对附带许可。

输出位于 `release`。可用 `node tests/desktop.cjs <解压后的exe路径>` 验证真实 WebView2 与本机模拟向量请求，追加 `--fixed-webview` 强制使用离线包的运行库。该测试使用临时配置目录，读取本地词库，不写入词库、不使用个人密钥。

仓库中的示例图由 AI 生成。第三方组件保留各自许可，Windows 包内附相应说明。本仓库暂未指定项目自身的开源许可证。

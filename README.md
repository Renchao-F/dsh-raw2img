# dsh-raw2img

把相机 RAW 文件转成 DeepSeek Harness（DSH）能直接理解的 PNG 预览。插件注册一个 `raw_to_png` 工具；模型调用后拿到原生图片（image content block），不需要再调 `read_image`。

## 收录声明

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.

## 能力

- TIFF 系 RAW（CR2、NEF、NRW、ARW、DNG、ORF、RW2、PEF、SRW、3FR、ERF、KDC、MRW、MOS）的**内嵌 JPEG 预览**。
- RAF、X3F、CR3 的容器识别；CR3 常见 HEVC 预览（部分机型/模式仍带 JPEG），没有可解码预览时需要外部解码器。
- EXIF 方向校正、长边缩放（默认 2048）、按附件存储的字节上限自动再压缩。
- 可选 dcraw 兼容解码器（子进程），处理没有内嵌预览或体积超过读入上限的文件。
- 聊天里的 RAW 预览卡片：缩略图、文件名、输出尺寸与字节数，文案跟随界面语言。
- 稳定错误码与可执行的中文/英文提示。

不做：去马赛克、镜头校正、色彩管理（输出是相机预览的缩放版）；不落盘 PNG（以 attachment 进入会话）。


## 安装

```sh
# 源码安装（当前未发布 NPM 包）
dsh plugin --profile web add github:Renchao-F/dsh-raw2img
```

在 DSH 里安装本地 bundle：

1. 打开 **Plugins** → **Add plugin**，选择本目录；或让 agent 调 `plugin_manager` 的 `install_bundle`，target 指向本目录的绝对路径。
2. 安装后确认 **Plugins** 里出现 "RAW image previews"（中文界面为 "RAW 图像预览"），然后刷新一次页面让浏览器半加载。
3. 新开一个会话，让模型转换一张 RAW；工具卡会直接显示预览图。

本仓库不写 profile 文件；安装与启用由 DSH 负责。

## 配置

在 profile 的 `cordis.yml` 或插件行里覆盖（全部可选）：

| 字段 | 默认 | 说明 |
|---|---|---|
| `maxEdge` | `2048` | 返回 PNG 的长边上限，64–8192 |
| `maxRawBytes` | `134217728`（128 MiB） | 单次读入内存的 RAW 上限；超出需配置外部解码器 |
| `externalCommand` | `''` | dcraw 兼容可执行文件；空串关闭外部解码 |
| `externalArgs` | `['-c', '-w']` | 放在文件路径前的参数；必须让解码器把 PPM 写到 stdout |
| `externalTimeoutMs` | `120000` | 单次外部解码的超时 |

示例：

```yaml
- id: raw2img
  config:
    maxEdge: 1600
    externalCommand: 'C:\tools\dcraw.exe'
```

## 用法

对话里直接说文件即可，模型会调用 `raw_to_png`：

> 看一下 D:\photos\IMG_0001.CR2 这张照片，告诉我构图问题。

工具返回的文本信封包含源路径、PNG 尺寸、字节数与预览来源（内嵌/外部）；紧随其后的是图片本身。聊天里显示为 RAW 预览卡片：缩略图 + 文件名 + 尺寸/大小，随界面语言切换。

## 模型看到什么

```text
<path>D:\photos\IMG_0001.CR2</path>
<type>image</type>
<content>
image/png RAW preview, 2048x1365 px, 1834221 bytes (source: embedded 5184x3456 px)
</content>
```

加上一个 `image/png` 内容块。图片小、方向正，足够判断构图、曝光、对焦位置；它不是 RAW 的完整动态范围。

## 限制

- **预览质量**：使用相机生成的 JPEG 预览，暗部/高光恢复能力弱于 RAW 解码器。
- **CR3/RAF/X3F**：CR3 的预览通常是 HEVC（部分机型/模式仍带 JPEG），RAF/X3F 封装各异；没有可解码预览时必须配置 `externalCommand`。外部解码器建议用 LibRaw 的 `dcraw_emu`：dcraw 9.28 不支持 CR3，且为 GPL 许可。
- **CR2 的传感器数据是 SOF3 无损 JPEG**：扫描会明确拒绝，不会把传感器数据当成预览；这类文件请依赖真实预览或外部解码器。
- **远程文件系统**：外部解码器只能处理 Host 上存在的路径。
- **内存**：一次读入完整 RAW；`maxRawBytes` 是硬上限。
- **预览卡片范围**：只显示缩略图（最大 320px 高），点击不放大、不支持另存；右侧栏 RAW 浏览与批量转换仍未实现，见 [UI 融入选项](docs/design/ui-integration-options.md)。

## 开发

```sh
npm install
npm test
npm run test:coverage
npm run typecheck
npm run gate
npm run smoke -- "D:\photos\IMG_0001.CR2"   # 用真实 RAW 验证解码，不经过 DSH
```

规则与设计：`AGENTS.md`、[架构](docs/architecture.md)、[agent-native 设计规则](docs/design/agent-native-repo-rules.md)。

## 许可证

本项目以 [MIT](LICENSE) 许可发布，© 2026 Renchao-F。

# 架构

本文是运行契约：插件形态、数据流、对外接口、失败语义与限制。为什么这样取舍见 [agent-native 设计规则](design/agent-native-repo-rules.md) 与 `.agents/notes/`。

## 形态

一个 DSH bundle（`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`），插入一行 Host 插件 `raw2img`。入口 `src/index.js` 是纯 ESM JavaScript，没有构建产物；浏览器半 `client.js` 由 DSH 的浏览器模块加载器加载。DSH 从安装目录解析 `@deepseek-ai/*` 包，bundle 自身只依赖两个纯 JS npm 包（`jpeg-js`、`fast-png`）。

```text
cordis.patch.yml     插入 { id: raw2img, name: dsh-raw2img }
client.js            浏览器半：注册 raw_to_png 的工具卡（缩略图）
src/index.js         name / inject / Config / apply：等待 attachments 后注册工具
src/tool.js          raw_to_png 定义、参数校验、信封文本、render
src/raw2img.js       解析路径 → 读字节 → 解码 → 字节预算编码 → saveImage
src/route.js         图像能力路由检查
src/config.js        Config schema 与 resolveConfig 校验
src/core/            纯函数解码层（无 ctx、无 IO）
  format.js          容器嗅探（TIFF / CR3 / RAF / X3F）
  tiff.js            TIFF/EXIF IFD 遍历，取预览与方向标签
  jpeg.js            JPEG 标记扫描、尺寸、EXIF 方向
  decode.js          内嵌预览定位、JPEG/PPM 解码、缩放
  transform.js       方向变换与面积平均缩放
  png.js             8bit RGBA PNG 编码与字节预算循环
  ppm.js             外部解码器 stdout 的 P6/P5 解析
  external.js        dcraw 兼容子进程（可选）
  errors.js          Raw2ImgError 与稳定错误码
```

## 数据流

1. `ctx.fs.resolve(file_path)` 得到稳定 target；`ctx.fs.stat` 报告大小或不存在。
2. `ctx.get('attachments')` 与部署限制（`imageLimits`）决定 `maxEdge` 上限；缺 attachment 服务时不注册工具。
3. `ctx.fs.readBytes(target, signal, maxRawBytes)` 一次读入；超过上限且未配置外部解码器时直接失败。
4. `decodeRawPreview` 先用 TIFF 标签定位预览，再用全文件 JPEG 扫描兜底；没有预览则按容器给出可执行的失败信息。
5. JPEG 解码后按 EXIF 方向校正，再按长边 `maxEdge` 做面积平均缩放。
6. `encodeWithinBudget` 把 PNG 压到 `imageLimits.maxImageBytes` 内，必要时逐次缩小长边。
7. `attachments.saveImage({ data, mediaType: 'image/png', name })` 持久化，返回 `ImageRef`。
8. `render` 输出两段 content：文本信封 + `{ type: 'image', attachment }`；模型直接看到图，不需要再调 `read_image`。
9. `client.js` 从结果 content 取 image block，经 `loadImage` 渲染缩略图；不重新解码。

外部解码器是第 4 步的可选分支：`externalCommand` 非空、且文件没有内嵌预览（或超过 `maxRawBytes`）时，对 `ctx.fs.processPath(target)` 运行 `[externalArgs..., path]`，读取 stdout 的 PPM/JPEG。它只在本地文件系统后端上有效；远程 fs 后端下该路径在 Host 不存在，错误信息会指回内嵌预览限制。

## 对外接口

### 工具 `raw_to_png`

| 参数 | 类型 | 必填 | 语义 |
|---|---|---|---|
| `file_path` | string | 是 | 经 `ctx.fs` 解析的 RAW 路径 |
| `max_edge` | integer | 否 | 覆盖本次长边上限；小于 64 拒绝，超过配置值时被夹到配置值 |

输出是对象：`path`（源文件进程路径）、`image`（attachment 引用：`attachmentId`/`mediaType`/`bytes`/`width`/`height`）、`preview`（`source` 为 `embedded` 或 `external`，以及解码前的 `width`/`height`）。`presentationMeta` 只存 `{ path }`，不复制 attachment 引用——content 里的 image block 已是唯一记录。

参数与输出的 schema 是注册表的 **wire JSON Schema**（`required` 是属性名数组）；不要使用 author DSL 的逐属性 `required: true`，注册表会在 `register()` 时拒绝，`tool-schema` gate 专门拦这一类错误。

### 配置

| 字段 | 默认 | 边界 | 作用 |
|---|---|---|---|
| `maxEdge` | 2048 | 64–8192 | 返回 PNG 的长边上限 |
| `maxRawBytes` | 128 MiB | 1 MiB–1 GiB | 单次读入内存的 RAW 上限；超出需要外部解码器 |
| `externalCommand` | `''` | 字符串 | dcraw 兼容可执行文件；空串关闭该层 |
| `externalArgs` | `['-c', '-w']` | 字符串数组 | 放在路径前的参数，必须让解码器把 PPM 写到 stdout |
| `externalTimeoutMs` | 120000 | 1000–600000 | 单次外部解码的墙钟上限 |

`resolveConfig` 在激活期校验；非法值让插件加载失败，而不是静默降级。

### 依赖的 DSH 接口面

`ctx.tools.register`、`ctx.fs.resolve/stat/readBytes/processPath`、`ctx.get('attachments'|'llm')`、`ctx.inject`、`attachments.imageLimits/saveImage`、`llm.resolveModelInfo`、`exec.signal`、`exec.agent.session.requestHeader()`。这些结构在 `types/plugin.d.ts` 中声明为本地契约；它们来自安装版文档与源码，不从 asar 里导入类型。

浏览器半依赖 `ctx.slots.inject/register`、`ctx.locale.register/bind`、工具视图 props（`phase`/`block`/`loadImage`）以及 slot 的 `tool.call.toolview` keyed 注册。它**不**声明 `tool.call.images`——该 child slot 归内置 `read_image` 所有，第二个声明者会在加载时抛错。

### Client 卡片

`client.js` 以 keyed `tool.call.toolview` 接管 `raw_to_png` 结果行：`preparing`/`start` 显示转换中，`result` 从 content 的 image block 取 attachment，经宿主 `loadImage` 渲染缩略图；文件名取 `presentationMeta.path`，来源从信封文本解析，失败显示错误文本。它不重新解码，也不声明 `tool.call.images`（归 `read_image`）。完整行为与验证清单见 [UI 融入选项](design/ui-integration-options.md)。

## 解码分层

| 层 | 输入 | 输出 | 依赖 | 失败码 |
|---|---|---|---|---|
| 内嵌预览 | 完整 RAW 字节 | JPEG 流 | 无 | `RAW_NO_PREVIEW` / `RAW_UNSUPPORTED_FORMAT` |
| 外部解码器 | 文件路径 | PPM/JPEG stdout | 用户配置的可执行文件 | `RAW_EXTERNAL_BACKEND_FAILED` |

顺序按固定成本：内嵌预览 1–8 MB，解得快；去马赛克只在无预览时发生，且不进入 Harness 进程。CR3 常见 HEVC 预览（部分机型仍带 JPEG），RAF/X3F 封装各异；无可用预览时报 `RAW_NO_PREVIEW`。CR2 的传感器数据是 SOF3 无损 JPEG，扫描必须拒绝 SOF3/算术帧，否则会误选最大"预览"。

## 错误码

| 码 | 触发 | 模型看到的补救方向 |
|---|---|---|
| `RAW_ARGS_INVALID` | 空路径、非法 `max_edge` | 修正参数 |
| `RAW_NOT_FOUND` | stat 为 undefined | 检查路径 |
| `RAW_TOO_LARGE` | 超过 `maxRawBytes` 且无外部解码器 | 提高上限或配置 `externalCommand` |
| `RAW_UNSUPPORTED_FORMAT` | 不认识的容器且找不到 JPEG | 确认是相机 RAW |
| `RAW_NO_PREVIEW` | 已知容器但没有可解码 JPEG 预览 | 配置外部解码器（LibRaw 系工具支持 CR3；dcraw 9.28 不支持） |
| `RAW_PREVIEW_INVALID` | 预览结构可读但 JPEG 解不开 | 文件可能损坏，或改用外部解码器 |
| `RAW_IMAGE_UNSUPPORTED_MODEL` | 路由未声明 image 输入 | 换图像模型 |
| `RAW_ATTACHMENT_UNAVAILABLE` | 没有 attachment 服务 | 部署缺少附件存储 |
| `RAW_ATTACHMENT_REJECTED` | `saveImage` 拒绝 | 查看附件存储的限制 |
| `RAW_DEPLOYMENT_UNSUPPORTED` | 部署不接受 image/png | 该部署不能返回 PNG |
| `RAW_EXTERNAL_BACKEND_FAILED` | 启动失败、超时、非零退出、输出非法 | 检查命令与参数 |

## 限制

- **预览不等于 RAW 解码**：不做去马赛克、镜头校正、色彩管理；输出是相机 JPEG 预览的缩放版，色彩以预览的 sRGB 为准。
- **内存**：一次持有完整 RAW 与解码后的 RGBA；128 MiB 是硬上限，实际还受 Node 堆限制。
- **并发**：附件写入按内容寻址、彼此独立；并发大图会争抢内存，这是容量问题。
- **远程文件系统**：`ctx.fs` 可能是远程后端；外部解码器只能处理 Host 上存在的路径。
- **UI 范围**：仅 `raw_to_png` 的缩略图卡（最大 320px 高），无右侧栏、批量、放大或导出；见 [UI 融入选项](design/ui-integration-options.md)。

## 验证

- `npm test`：97 个 spec（10 个文件），覆盖容器嗅探、TIFF/EXIF、JPEG 扫描（含 SOF3 拒绝）、方向、缩放、PNG 预算、PPM、外部子进程、工具编排、插件注册与 gate 自身的纯函数。
- `npm run test:coverage`：`src/**` 行覆盖 85%+、分支 80%+（CI 门槛）。
- `npm run gate`：文档预算、工具链、指令指针、manifest（含 client 入口、keyed 注册与 `node --check`）、locale、notes、JSDoc。
- 已验证：一张 29 MB DNG 走通内嵌预览（4096×3072、方向 6，输出 1536×2048）；`client.js` 通过语法与注册检查。
- 仍未验证：卡片在运行实例中的渲染、外部解码器、更多机型，以及安装后的端到端行为。

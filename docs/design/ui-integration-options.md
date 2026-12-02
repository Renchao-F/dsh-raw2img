# dsh-raw2img 的 UI 融入选项

本文回答"界面怎么融入 DSH"：先拆清有哪几层界面，再给候选方案、推荐顺序和 Host 侧接缝。事实来自安装版 `dsh-doc` 的插件文档与已安装包源码；**O1 已实现**，其余方案仍在设计阶段。

## 0. 结论

1. **模型侧已经完成**：`raw_to_png` 直接返回 PNG 的 image content block，模型不需要再调 `read_image`。
2. **O1 已落地**：`client.js` 注册 `tool.call.toolview`，聊天里能看到缩略图、文件名、尺寸与大小。
3. **下一步按需 O2**（右侧栏 RAW 预览）；O3（批量面板）在出现批量需求前不做。
4. **接缝保持 Host 先行**：转换逻辑仍在 Host，Client 只把 attachment 渲染成图。这样界面方案怎么变，都不会重写解码。

## 1. 四层"界面"

| 层 | 用户在哪里看到 | 当前状态 | 技术形态 |
|---|---|---|---|
| 模型可见 | 模型请求里的 content | 已实现 | `{ type: 'image', attachment }` content block |
| 对话工具卡 | 聊天流里的 `raw_to_png` 结果 | 已实现（O1） | Client slot `tool.call.toolview` |
| 右侧栏 | 打开某个 RAW 文件时 | 未实现 | `documentPreviews` + 侧栏 tab |
| 输入区 | 输入框附件/按钮 | 未实现 | `conversation.composer.dock` |

四层互相独立：模型可见不等于用户可见，用户可见也不要求经过工具调用。混在一起设计，会把"给模型看"和"给人看"绑死。

## 2. DSH 的 UI 扩展点（安装版）

- **Client 半**：`package.json` 增加 `dsh.client`（`platform: 'web'`、`immediately`、`inject`）与 `./client` export；`client.js` 通过 `window.__ModuleLoader__.load({ id, factory })` 注册懒工厂，React 来自浏览器模块表，不装第二份。
- **Slot**：`ctx.slots.inject(owner, () => ctx.slots.register({ name, key, ... }, Component))`；slot 有 owner 生命周期，owner 收起时自动反注册。样式与文案跟随宿主主题与 locale 服务，不写死颜色、不替换 app root。
- **`tool.call.toolview`**（session 级、keyed）：为自己的工具注册结果卡片，props 含 `callId/toolName/phase/block/cwd/openFile/inspect/loadImage` 等。**这是 O1 的入口**。
- **`tool.call.images`**（single）：工具结果图库，已被内置 `read_image` 的卡片声明；第二个声明者加载即抛错。**不要声明它**，需要显示图片时自己用 `loadImage` 渲染 `<img>`。
- **`documentPreviews.register({ id, extensions, title, ... })` + `sidebar.right.tab.document`**：为扩展名注册打开器，body 收到 `resourceAddress/content` 等。**这是 O2 的入口**。
- **`ctx.sidebarRightTabs.register(...)` + `sidebar.right.pane.tab`**：右侧栏自定义面板。**这是 O3 的骨架**。
- **`conversation.composer.dock`**：输入区有预留空间的装饰/按钮，适合放一个"导入 RAW"入口（O4）。
- **Client 与 Host 通信**：`ctx.remote`（连接 RPC），例如 `remote.workspaceFiles.readBytes(sessionId, path)`。浏览器里不能 `spawn`、不能解码 RAW，所以任何需要转换的 UI 都必须调 Host 方法。

验证状态：以上名称与 props 来自 `host-plugin.md`、`ui-plugin.md`、`practices.md` 与已安装的 `dsh-client-ui-*` 包源码；未在运行实例中通过 `Slots.listSubTree` 核对，落地前应核对一次。

## 3. 四个候选方案

### O0 保持无 UI（现状）

- 交互：用户只看到通用工具卡与文本信封；模型能看到图。
- 实现：零。
- 成本/风险：0。
- 适用：只关心模型能否读图、自己不需要在聊天里确认。

### O1 工具卡缩略图（已实现）

- 交互：`raw_to_png` 结果卡显示缩略图、RAW 文件名、输出尺寸/大小与"内嵌预览/外部解码"徽标。
- 实现：`client.js` 注册 `tool.call.toolview`；从结果 content 的 image block 取 `ImageAttachmentRef`，用 props 的 `loadImage(ref)` 换成受权 URL 渲染 `<img>`。
- 成本：一个 `client.js` + manifest 的 `dsh.client` 字段。
- 风险：slot props 随版本漂移，需按安装版本核对；图片 URL 的生命周期由宿主管理，不要在组件里缓存 blob。

### O2 右侧栏 RAW 预览（按需）

- 交互：在文件树/聊天里打开 `.CR2/.NEF/.ARW/...` 时，右侧栏出现"预览"页，显示转换后的 PNG 与元数据；可切换"内嵌预览/外部解码"。
- 实现：`ctx.documentPreviews.register({ extensions: [...], ... })` 注册打开器；body 通过 Host 新增的远程方法拿到 attachment（或 PNG 字节）再渲染。
- 成本：新增 Host service/remote 方法 + 一个侧栏组件；需要处理缓存、取消、大文件。
- 风险：RAW 文件大、重复打开会重复解码；需要按 `(path, mtime, maxEdge)` 做缓存；远程 fs 后端下路径不可用于外部解码。
- 适用：用户在 DSH 里直接浏览拍摄素材。

### O3 批量面板（暂缓）

- 交互：右侧栏 tab，选择目录/多选文件，批量转换，网格预览，导出选中项。
- 实现：`sidebarRightTabs.register` + 面板组件 + 批量 Host 任务（`ctx.jobs`）。
- 成本：高；需要进度、取消、失败重试、结果落盘策略。
- 适用：一次整理一整趟拍摄。没有这个工作流之前，O3 是过度设计。

### O4 输入区入口（可选）

- 交互：输入框 dock 放一个"导入 RAW"按钮，选文件后触发一次转换并把结果作为附件。
- 实现：`conversation.composer.dock` + 宿主上传/附件 API。
- 适用：用户的工作流从"上传一张照片"开始，而不是从对话里说路径。

## 4. 推荐路线

下面是布局草图，不是实现截图；用来判断信息量是否够，不承诺视觉细节。

```text
O1 工具卡
┌──────────────────────────────────────────────┐
│ RAW 预览 · IMG_0001.CR2           内嵌预览    │
│ ┌──────────────────────────────────────────┐ │
│ │              [ 缩略图 2048×1365 ]         │ │
│ └──────────────────────────────────────────┘ │
│ 2048×1365 · PNG 1.8 MB                        │
└──────────────────────────────────────────────┘

O2 右侧栏
┌─ 会话 ─────────────────┬─ IMG_0001.CR2 ─────┐
│ …                      │ [ 预览图 ]          │
│                        │ 内嵌预览 5184×3456  │
│                        │ 输出 2048×1365      │
│                        │ [打开原图] [导出]   │
└────────────────────────┴────────────────────┘
```

O1 的信息量（文件名、来源、输出尺寸/大小）已经能回答"模型看到的是不是这张、方向对不对"；O2 多了主动浏览与导出。O1 已完成。

1. **O1 已完成**：`client.js` 注册 keyed toolview，缩略图随结果出现；Host 侧未改动。
2. **O2 按需做**：只有当用户开始在侧栏打开 RAW 文件时才做；它需要先有 Host 的远程方法，成本是 O1 的 3–4 倍。
3. **O3 等到出现批量需求**：批量意味着进度、取消、落盘与清理策略，是独立项目。
4. **O4 与 O1 可并存**：如果用户的起点是"上传照片"，再加输入区入口。

判断标准不是"哪个界面更完整"，而是"用户下一个高频动作是什么"。当前缺的是确认，不是批量。

## 5. 接缝：Host 先行，UI 后接

现在 `src/raw2img.js` 的 `renderRawToPng(ctx, execution, request, config)` 是唯一实现；工具只是它的一个调用者。UI 落地时应该复用它，而不是在 Client 里重写解码。

推荐的重构（未来版本，不在本版本内）：

1. 把 `renderRawToPng` 收敛成 `render(request, { signal })`：去掉对 `ToolExecution` 的依赖，路由检查留在 tool 层；初始化时把 `ctx.fs` 与 `attachments` 注入 service。
2. 注册 Host service `raw2img`，方法 `render({ path, maxEdge })` 返回 `ImageRef`；工具与远程方法都调它。
3. Client 通过 `ctx.remote` 调用；浏览器只负责把 attachment 换成 URL 并渲染。
4. 缓存放在 Host：内容寻址的 attachment 已经去重字节，但重复解码仍会发生；按 `(processPath, mtimeMs, maxEdge)` 做小型 LRU 即可。

这样做的收益：O1/O2/O3 都只新增 Client 组件与一个远程方法，解码、错误码、配额逻辑只有一份。

## 6. O1 实现（已落地）

`client.js` 的实际结构：

- `window.__ModuleLoader__.load({ id: 'dsh-raw2img', factory })`；`inject: ['slots', 'locale']`。
- `ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({ name: 'tool.call.toolview', key: 'raw_to_png', locale: 'raw2img' }, Card))`。
- `Card` 按 `phase` 分支：`preparing`/`start` 显示转换中；`result` 从 `block.content` 找 `{ type: 'image', attachment }`，调用 `props.loadImage(attachment)` 取 URL。
- 文件名取 `block.meta.path`；来源徽标从信封文本 `(source: embedded|external …)` 解析；失败时显示首段文本。
- 文案通过 `ctx.locale.register('raw2img', { zh, en })` + `bind`，随界面语言切换。
- 不声明 `tool.call.images`（归 `read_image`），不在浏览器解码，不把附件引用复制进 meta。

静态验证：manifest gate 检查 `__ModuleLoader__.load`、`key: 'raw_to_png'`、禁止 `tool.call.images`，并跑 `node --check client.js`；运行中的渲染仍需安装后确认。

## 7. 验证清单

安装 bundle 后：

1. **Plugins** 里出现 "RAW image previews"，详情页无诊断；图标可解码。
2. 新会话调用 `raw_to_png`，工具卡出现缩略图，与模型看到的是同一张 attachment；文件名、尺寸、大小与来源徽标正确。
3. 失败调用（例如没有预览的 CR3）显示"预览不可用"与错误文本，不显示破图。
4. 切换中英文，卡片文案来自 locale 命名空间而非硬编码。
5. 重启 DSH 后历史会话里的图片仍能显示（attachment 是持久的）。
6. 无浏览器控制时，只能确认 manifest、exports、locale、icon、client 静态检查；渲染结果必须标注"未验证"。

## 8. 不做什么

- **不在浏览器里解码 RAW**：没有 Node/原生解码器，且把几十 MB 文件传进 WebView 没有收益。
- **不声明 `tool.call.images`**：它与 `read_image` 的卡片冲突，装载即抛错。
- **不复制内置图片卡**：那是内置包的实现细节；用 `loadImage` 自己渲染即可。
- **不为未验证的界面先写 mock HTML/截图工具**：用真实安装结果当预览。
- **不把解码逻辑搬进 Client**：那会让"模型可见"和"人可见"两条链路分叉。

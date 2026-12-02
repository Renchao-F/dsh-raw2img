# 从 deepseek-harness 抽离的 agent-native 仓库设计规则

本文回答一个问题：一个仓库要长成什么样，AI agent 才能在**没有人类口头补充**的情况下稳定地改对它？样本是 `D:\selfDev\deepseek-harness`（下称 harness），一个约 2.3 万文件的 TypeScript monorepo；结论是一套可以缩到单包小项目的规则。

## 0. 一句话结论

agent-native 不是"给 AI 多写文档"，而是把**每次会话重建语境的成本**当成架构约束：常驻规矩只放每会话都要用的，可判定的约束交给 gate，判断理由交给决策记录，其余事实各有唯一归属并互相链接。

五条核心判断：

1. **规则分三层**：常驻指令（AGENTS.md）、可执行契约（gate + spec）、决策记忆（notes）。三者不能互相替代。
2. **能机器判定的规则必须可执行**，否则一定腐烂；不能判定的必须有单一事实源和链接。
3. **指令要分层**：根文件只放每会话都需要的，子树文件只补本子树专属的，任何事实只在一个地方展开。
4. **规模可以砍，机制不能砍**：小项目砍掉的是矩阵、双语、快照规模，不是预算、gate、spec、notes。
5. **agent 的产出要用"它能否自己验证"来衡量**：报告命令与结果，不以"看起来对"结束。

## 1. 观察样本

只统计为 agent 服务的基础设施，不统计业务代码：

| 指标 | 数量 | 说明 |
|---|---|---|
| 非快照 AGENTS.md | 17 份 / 466 行 | 根 + 各子树，含 `.agents/notes` 三层 |
| Skills | 22 个 | `.agents/skills/*/SKILL.md` |
| `verify-*` 脚本 | 88 个 | 仓库级机械检查 |
| `gen-*` 脚本 | 29 个 | 生成器，多数带 `--check` 孪生 |
| `check-*` 脚本 | 2 个 | 结构约束类 |
| 录制快照场景 | 369 个 | `snapshots/**/snapshot.yml` |
| 文档字数预算 | 7 条 | `scripts/doc-budgets.manifest.json` |

这些数字本身不是目标；目标是它们背后的七个模式。

## 2. 七个模式

### P1 分层指令：常驻与局部分离

**问题**：把所有规矩写进一个根文件，文件会膨胀到没人读完；写在代码注释里，agent 每次会话看不到；写成 wiki，过期后没人删。

**机制**：根 `AGENTS.md` 放"每个会话都要在上下文里"的规矩，每条 1–3 行并链接它的 home；子树 `AGENTS.md` 只补本子树专属规则；`CLAUDE.md` 是指向同级 `AGENTS.md` 的指针，让不同 agent 工具读同一份字节；每份常驻文档有词数上限。

**证据**：

- `docs/AGENTS.md:19-35` 是一张 tier 表，逐行定义"哪类事实住哪一层、每层不写什么"；`:37` 用一句话给出归属判定：bug→postmortem、理由→Agent Note、步骤→cookbook、类型→subsystems、包契约→README、常驻规矩→根 AGENTS.md。
- 根 `AGENTS.md` 192 行，:`188` 规定"`CLAUDE.md` 是 symlink，改真正的文件"。
- `scripts/doc-budgets.manifest.json` 只有 7 条上限（根 2080 词、`docs/AGENTS.md` 1430 词等），`verify-doc-budgets` 拒绝超限和缺失。
- 实测 `git ls-files -s CLAUDE.md` 的模式是 `120000`（symlink）；但这台机器的 `core.symlinks=false`，检出后 `CLAUDE.md` 退化成内容为 `AGENTS.md` 的普通文件。**跨平台时指针机制必须有 gate 兜底**，否则 agent 读到的是两套指令。本项目新建 `CLAUDE.md` 时同样失败：普通用户权限拿不到创建 symlink 的特权，最终写入 `@AGENTS.md` 指针文件，gate 接受两种形态。

**规则**：

- **R1** 根 AGENTS.md 只写"每会话都要"的规矩，一条 1–3 行，并链接展开它的地方。
- **R2** 子树 AGENTS.md 只写本子树专属规则，禁止复述根文件已有内容。
- **R3** `CLAUDE.md` 永远是指针，不写第二份；gate 同时接受 symlink 与单行 `@AGENTS.md` 指针文件。
- **R4** 每份常驻文档有词数预算；超限先搬走、再压缩，最后才抬上限。

### P2 可执行规约：gate 是规则的运行时

**问题**：文档里的"必须""禁止"没有执行力；人类评审不稳定，agent 更不会自觉。

**机制**：能机械判定的约定全部落成 `verify-*` 脚本；生成器必须配 `--check` 孪生，禁止手改生成物；存量债务用"精确 baseline + 只许删除/降数"；语法树扫描类 gate 设最小语料量，防止扫描范围被收窄后假绿；所有 gate 进一个带依赖图、环检测和聚合名的 runner。

**证据**：

- 88 个 `verify-*` 与 29 个 `gen-*`：生成物（tool catalog、config catalog、module graph、CLI help、session format）都有对应的 `--check` 入口，手改会被 CI 拒绝。
- `scripts/run-gates.ts:50-70` 的 `Gate` 接口带 `needs`（先决）、`after`（等结算但不要求成功）、`quick`（进 build-free 聚合）、`allowFailure`、`retries`；`:20-44` 是 24 个聚合名（`doc-sync`、`hygiene`、`ci-static`…）。runner 在启动时校验重复 id、未知依赖和依赖环。
- 存量债务模式：`verify-client-ui-i18n` 要求所有客户端 UI 文案走 locale 字典，并设最小源文件数 450 的常量（`scripts/verify-client-ui-i18n.ts:15`），源文件少于该数直接报"发现范围被收窄"，防止扫描 0 个文件也能通过。
- `scripts/AGENTS.md` 把 gate 自身的规矩也写成三条：pnpm 免 shell 调用、路径归一化、**防空/防收窄语料**，并要求每个 admit/exclude 形式都有 spec。

**规则**：

- **R5** 每条"必须/禁止"先问"能否机器判定"；能，就写成 gate 模块并注册进 runner，文档只链接它。
- **R6** 生成物一律配 `--check`，禁止手改；生成器与检查器同源。
- **R7** 存量债务用 baseline 文件固定，命令只允许删除条目或降低计数，永不提供"新增例外"。
- **R8** 扫描类 gate 设最小语料量，并在 spec 里覆盖每种准入/排除形式。
- **R9** gate 收敛到一个 runner：依赖关系写在数据里，不藏在 shell 顺序里。

### P3 测试即证据：spec 是行为契约

**问题**：agent 会写"验证通过"却只跑了类型检查；测试命名混用、位置分散，评审无法判断覆盖了什么。

**机制**：单元测试统一 `*.spec.ts`，放在被测代码旁的 `tests/`；用户/模型可见输出用"录制→回放"快照，CI 只读；覆盖率是门槛而不是参考；测试描述行为而不是实现；只在昂贵或非确定边界 mock。

**证据**：

- 包级测试在 `packages/<group>/<pkg>/tests/*.spec.ts`；全仓几乎不存在 `*.test.ts`，仅有的三个在 experimental 示例里，属于产物而非标准。
- 根 `AGENTS.md:89` 明确"`test:coverage` 而不是 `test` 是 CI 覆盖率门槛"，覆盖率口径是 `packages/*/*/src` 的逐文件 100%。
- `docs/testing.md` 的原则：`Verify the world, not the self-report`（`:33`）与 `Test the real entry path`（`:37`）；只证明 plumbing 的单测不算产品证据。
- `snapshots/` 有 369 个场景，`snapshot.yml` 只有 `version/scenario/profile/recording` 等少量字段；回放模式在 CI 只读，录制和刷新只在本地、逐 diff 审查。

**规则**：

- **R10** 测试只用一个后缀、一个位置约定；新行为先写会失败的 spec。
- **R11** 覆盖率是门槛；小项目可以降百分比，但不能没有门槛。
- **R12** 用户/模型可见的长链路输出用录制回放；纯函数与解析器用 fixture 单测，不引入快照框架。

### P4 决策记忆：notes 记录为什么，并强制写替代方案

**问题**：三个月后 agent（和人）会重新提出已经否决过的方案；代码只能说明"是什么"，说明不了"为什么不选另一个"。

**机制**：`.agents/notes/` 用路径编码状态与类别（`implemented|proposed|rejected` × `architecture|process|feature|bug-fix|simplification|testing`），文件名 `yyyy-mm-dd-slug.md`；implemented note 用固定骨架 `Problem / Decision / Alternatives considered / Consequences`；`Alternatives considered` 强制存在；归档冻结、不建中心索引。

**证据**：

- `.agents/notes/README.md:93-117` 给出骨架与强制项：没有替代方案就无法防止翻案；proposal 期标题（`## Proposal`、`## Acceptance criteria`）在 implemented note 里会被 gate 拒绝。
- `scripts/agent-note-tree.ts:12-19` 把生命周期与类别定义为闭合集合，新增类别必须同时改 README；`:47-50` 直接报错 `INDEX.md`：集中索引被禁止，靠目录结构与搜索。
- `.agents/notes/AGENTS.md` 要求每篇新 note 触发 supersession 检查，并在同一 PR 归档被取代的三件套。

**规则**：

- **R13** 只为"代码与测试解释不了的持久决策"写 note；机械改动不写。
- **R14** 固定骨架，`Alternatives considered` 必填；implemented 用现在时描述已发布现实。
- **R15** 用路径表达状态，不建索引；归档只移动、不改写，且标注归档日期。

### P5 工作流封装：skill 是可执行程序

**问题**：同一个多步流程（发版前检查、归档 note、生成升级指南）每次由 agent 临场发挥，步骤会漂移。

**机制**：`.agents/skills/<name>/SKILL.md`，YAML frontmatter 只有 `name` 与 `description`，正文是命令式步骤与可执行命令块；一个 skill 只做一件事；能被 gate 化的步骤直接调用仓库脚本。

**证据**：

- 22 个 skill 分为流程类（pre-push checks、PR description、归档 note）、审查类（code review、prose standard、error handling）、设计类（UI/UX、官方图标）。
- `verify-skill-invocation-metadata` 强制 frontmatter 首行是 `---`、内容是 YAML object，并且 `name`/`description` 存在。
- `dsh-pre-push-checks` 的正文是带顺序的命令，先确认基线（`change-scope --base <ref>`）再决定跑哪些检查，而不是"建议跑测试"。

**规则**：

- **R16** 重复三次以上的多步流程写成 skill；frontmatter 只放 `name` 与 `description`。
- **R17** skill 正文是可执行步骤，不是背景介绍；能调 gate 就不重写判断逻辑。

### P6 文档分层：一个事实只有一个家

**问题**：同一规则散落在 README、设计文档、注释里，改一处漏三处；agent 读到互相矛盾的版本。

**机制**：文档按 tier 分层，每层有明确的"该写/不该写"；同一事实只有一个 home，别处只留链接；高层的文档只描述子树的职责与高层行为，细节下沉；常驻文档受字数预算约束。

**证据**：

- `docs/AGENTS.md` 的 tier 表覆盖根指令、子树指令、architecture、subsystems、Agent Notes、defensive-patterns、core-guidelines、postmortem、persistence-changes、cookbook、user、包 README、生成参考、skills 共 15 层，并逐行写明"不属于这里"的内容。
- 同文件的 slop checklist（`:62-74`）列出重复规则、过期状态标注、手抄目录、推理过程、段落墙、强调通胀——这些都是 agent 写文档时的高频退化。
- 双语文档用同目录三件套 `foo.md` / `foo.zh.md` / `foo.i18n.yaml`，记录每个小节的内容哈希；gate 只能证明"这一版内容确认过一致"，语义正确性仍归评审。

**规则**：

- **R18** 先判定事实属于哪一层，再写；写完检查别处是否需要删掉重复。
- **R19** 高层文档只写职责、边界与链接；细节放在拥有它的最低层。
- **R20** 双语/多版本文档用"配对 + 哈希记录"，gate 证明一致性，不承诺语义正确。

### P7 边界所有权：别人的树要有自己的门牌

**问题**：agent 最常犯的错是顺手改 vendor、生成物、录制快照，把上游或稳定性契约一起改掉。

**机制**：`vendor/`、`snapshots/`、`website/`、`native/` 各有自己的 `AGENTS.md`，声明"这棵树谁拥有、什么不能做、改动记录在哪"；生成参考禁止手改，只能走生成器。

**证据**：

- `vendor/AGENTS.md` 规定 `vendor/*/src/` 不许随手改，本地分歧必须记进 `vendor/README.md`。
- `snapshots/AGENTS.md` 说明快照目录的唯一职责、文件命名代际与规范化固定点。
- `website/AGENTS.md` 禁止在站点树里放第二份文档树。

**规则**：

- **R21** 非自有的树（vendor、生成物、录制数据、站点）单独写 AGENTS.md：所有权、禁止事项、改动记录位置。
- **R22** 生成物只从生成器改；如果必须手改，先把生成器改成能产出它。

## 3. 规则总表

| 编号 | 规则 | harness 落地物 | dsh-raw2img 落地物 |
|---|---|---|---|
| R1 | 根指令只放常驻规矩 | 根 `AGENTS.md` 192 行 | `AGENTS.md` |
| R2 | 子树只补专属规则 | 17 份 AGENTS.md | 单包，暂无子树 |
| R3 | CLAUDE.md 是指针 | symlink（mode 120000） | `CLAUDE.md` 指针 + gate |
| R4 | 常驻文档有词数预算 | `doc-budgets.manifest.json` | `scripts/doc-budgets.json` |
| R5 | 可判定规则写成 gate | 88 个 `verify-*` | `scripts/gates/*.ts` |
| R6 | 生成物配 `--check` | 29 个 `gen-*` | 暂无生成物 |
| R7 | 存量债务 baseline 只减 | 多个 `.baseline.json` | 暂无存量债务 |
| R8 | 扫描 gate 设最小语料 | `MINIMUM_CLIENT_UI_SOURCES` | `plugin-manifest` 的 allowlist |
| R9 | gate 收敛到 runner | `scripts/run-gates.ts` | `scripts/run-gates.ts` |
| R10 | 统一 spec 后缀与位置 | `packages/*/*/tests/*.spec.ts` | `tests/**/*.spec.ts` |
| R11 | 覆盖率是门槛 | 逐文件 100% | 全局 85%/80% 阈值 |
| R12 | 长链路用录制回放 | 369 个 snapshot 场景 | 无（纯函数用 fixture） |
| R13 | 只为持久决策写 note | `.agents/notes/` | `.agents/notes/implemented/` |
| R14 | 固定骨架 + 替代方案 | README:93-117 | `agent-notes` gate |
| R15 | 路径编码状态，不建索引 | `agent-note-tree.ts` | `scripts/gates/agent-notes.ts` |
| R16 | 多步流程写成 skill | 22 个 skill | `raw2img-smoke` |
| R17 | skill 是可执行步骤 | pre-push checks | smoke 步骤清单 |
| R18 | 一个事实只有一个家 | tier 表 | 本文与 architecture 的分工 |
| R19 | 高层只写职责与链接 | docs/ 分层 | architecture 链接 design |
| R20 | 多版本配对记录 | 三件套 + i18n.yaml | 单语，仅 locale 键对齐 |
| R21 | 非自有树单独声明 | vendor/snapshots/website | 无 vendor |
| R22 | 生成物只从生成器改 | catalog 生成器 | 无生成物 |

## 4. 裁剪矩阵：小项目保留什么

单包项目（本仓库）保留机制、砍掉规模：

| 机制 | harness | dsh-raw2img | 裁剪理由 |
|---|---|---|---|
| 指令分层 | 根 + 6 类子树 | 根 1 份 + docs 内嵌 | 单包没有子树可分层；分层规则保留为"docs 只链接不重复" |
| CLAUDE.md | symlink | symlink 或 `@AGENTS.md` 指针 | Windows 检出可能不支持 symlink，gate 两种都接受 |
| 文档预算 | 7 条，2080 词上限 | 5 条，1200–6500 词 | 文档少，但预算机制保留 |
| gate | 88 + 29 生成器 | 7 个手写 gate | 没有生成物与多平台矩阵，保留"可判定即 gate" |
| 测试 | 逐文件 100% + 369 快照 | 97 个 spec + 85%/80% 阈值 | 没有多轮会话输出，纯函数用 fixture 更快更稳 |
| notes | 3 生命周期 × 6 类 | 2 个 implemented note | 项目只经历"已实现"决策，类别保留 architecture/process |
| skill | 22 个 | 1 个 smoke skill | 只封装一个重复流程：真实 RAW 的手工验证 |
| 双语 | 三件套 + 哈希 | 单语（中文文档 + 英文代码/契约） | 单人项目，翻译成本高于收益 |
| vendor | vendor 政策 | 无 | 不 vendor 任何代码 |

**砍掉的三样东西，以及为什么安全**：快照回放（没有模型可见的多轮输出）、双语配对（没有外部读者）、多包发布策略（私有单包）。它们的共同点是"为多人/多版本协作服务"；一旦项目出现第二个消费者，就应优先补回来。

## 5. 反模式

1. **一个大 AGENTS.md**：500 行后 agent 只读开头；规则之间的优先级也无法表达。
2. **规则只写在文档里**：没有 gate 的"必须"等于建议，三个月后必然失效。
3. **gate 只证明当前树通过**：不包含拒绝用例的 gate，会在扫描范围收窄时假绿。
4. **例外命令**：提供 `--allow-new` 之类的口子，baseline 会单调增长。
5. **双写 CLAUDE.md 与 AGENTS.md**：两份指令一旦分叉，agent 会按最后读到的那份执行。
6. **文档复述代码**：字段表、默认值、错误码抄进三处，改一处漏两处。
7. **把推理过程留在注释里**：注释应写契约与失败语义，不写"我先试了 A 又试了 B"。
8. **默认跑全量检查**：agent 会因此跳过检查；按改动面选择证据，全量交给 CI。

## 6. 30 分钟落地清单

1. 建 `AGENTS.md`：命令、布局、规则、Done 清单；`CLAUDE.md` 指过去。
2. 建 `docs/architecture.md`：契约、数据流、错误码、限制。
3. 建 `scripts/doc-budgets.json` + `verify-doc-budgets`，先给现有文档定上限。
4. 建 `scripts/run-gates.ts`：Gate 接口 + 依赖校验 + 顺序执行。
5. 加 3 个最痛的 gate：manifest/配置、locale 对齐、notes 骨架。
6. 定测试约定（后缀、位置、覆盖率阈值），接进 `npm run check`。
7. 写第一个 note，用固定骨架，逼自己写替代方案。
8. 把重复两次以上的流程写成 skill。
9. CI 只跑一个聚合：`npm run check`；本地也只要求它。
10. 每加一条规则，同时加一个 gate 或一个链接；否则不写。

## 7. 证据索引

| 主张 | 文件 | 观察 |
|---|---|---|
| 指令分层与归属判定 | `docs/AGENTS.md:19-37` | tier 表 + 一句话归属 |
| CLAUDE.md 是指针 | `AGENTS.md:188`；`git ls-files -s CLAUDE.md` | symlink mode 120000；本机检出退化为普通文件 |
| 文档预算 | `scripts/doc-budgets.manifest.json` | 7 条上限 |
| gate 依赖图 | `scripts/run-gates.ts:20-70` | Mode 聚合、needs/after/quick |
| 语料守卫 | `scripts/AGENTS.md`；`verify-client-ui-i18n.ts` | 最小源文件数常量 |
| spec 约定 | 全仓 `*.spec.ts` 分布 | 仅 3 个 `*.test.ts`，均在 experimental 示例 |
| 覆盖率门槛 | `AGENTS.md:89` | `test:coverage` 是 CI 门槛 |
| 快照机制 | `snapshots/**/snapshot.yml`（369 个） | 小 schema + 录制回放 |
| note 骨架 | `.agents/notes/README.md:93-117` | Problem/Decision/Alternatives/Consequences |
| note 树闭合 | `scripts/agent-note-tree.ts:12-50` | 生命周期/类别闭合，INDEX.md 报错 |
| skill 元数据 | `verify-skill-invocation-metadata.ts` | name/description 必填 |
| 非自有树 | `vendor/AGENTS.md`、`snapshots/AGENTS.md`、`website/AGENTS.md` | 所有权与禁止事项 |

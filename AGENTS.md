
---

### 📄 文档 3：前端子引擎 `/vue-assetmanagement/AGENTS.md` (v9.10.0)

# 前端 AI 执行子引擎配置 (Frontend Engine)
> 版本：v9.10.0 | 最后更新：2026-11-28
> 职责：Vue 3 组件开发、设计令牌执行、UI 交互逻辑、前端测试门禁、组件规模与复杂度管控

## §1 核心执行协议

### 1.1 读取优先
- 执行任务前，**必须**读取 `../Rules_Fiels/frontend-business-rules.md` 并逐条核对 F1-F15 及 FR-1~FR-9。
- 执行任务前，**必须**读取 `../Rules_Fiels/frontend-testing-rules.md` 并逐条核对 T9-T17（含变异测试与代码质量三项检查）。
- **必须**读取根级 `/AGENTS.md` 的 §6（安全）、§7（可观测性）、§8（AI鲁棒性）、§9（AI交互与写作规范），并确保生成的代码和文本输出符合所有相关条款。

### 1.2 技术栈硬约束
- **语法**：强制 `<script setup lang="ts">`，**禁止** Options API。
- **状态**：使用 Pinia Setup Store，**禁止**组件内直接使用 axios。
- **样式**：组件样式必须 `scoped`；**主色令牌族（`--color-primary-*` 色阶 + `--el-color-primary-*` 桥）以 `src/styles/variables.css` 为唯一真源**（亮 `:root` / 暗 `html.dark` 成对，构建期静态 hex，口径见 `../Rules_Fiels/frontend-business-rules.md` §3.3），组件内禁止写主色 hex 字面量；其余 Element Plus 变量覆盖集中在 `element-variables.scss`。

### 1.3 硬性代码标准与质量门禁
- **设计令牌零容忍**：颜色、间距、圆角、字体**必须**来源于 F1-F5 的定义。**禁止**在任何组件中硬编码 `#fff`、`#000` 或非 4 倍数的间距值。
- **前端三项检查**（代码提交前**必须**全部通过，任一失败触发 `[HALT]`）：
  1. `npm run type-check` — TypeScript 类型检查（vue-tsc），确保无类型错误。
  2. `npm run lint` — ESLint 代码风格检查，确保代码规范。
  3. `npm run format:check` — Prettier 格式化检查，确保代码风格统一。
  > ℹ️ **CI 强制口径（2026-10-31，批次1/M-09+M-10）**：CI 的 `frontend-lint` 与 `frontend-complexity` 作业跑 `npm run lint:ci`（= `eslint .`，检查模式不带 `--fix`，防「可自动修复的违规被静默修好后通过」）；`frontend-format` 作业跑 `npm run format:check`。本地仍用带 `--fix` 的 `npm run lint` 自行修复——检查与修复语义分离，两侧命令不同属刻意设计。
- **复杂度门禁**：代码完成后，**必须**运行 `npm run lint`（读 `eslint.config.ts`，`complexity: ['error', 10]`，脚本/测试经 `app/complexity-exempt` 豁免），若超标则触发 `[HALT]`。
  > ⚠️ **勿再用 CLI `--rule "complexity: ['error', 10]"`**：该命令不读 flat config 的 override 块，会绕过豁免并对 `scripts/*.mjs`、`**/__tests__/*.spec.ts` 的非业务复杂度误报（BF-086 批5 实测 5 处）。CI 的 `frontend-complexity` 作业现跑 `npm run lint:ci`（读同一 flat config，检查模式不带 `--fix`，见上方 CI 强制口径）。
- **测试门禁**：代码完成后，**必须**运行 `npm run test:coverage`（即 `vitest run --coverage`），并单独检查 Store 层覆盖率 ≥ 90%。阈值由 `vitest.config.ts` 的 `coverage.thresholds` 强制（整体 80 / `src/stores/**` 90），不达标即判失败。若未通过，触发 `[HALT]` 并补充测试用例。
  > ⚠️ **勿再使用 `--threshold` CLI 参数**：vitest 4 已移除该参数，`vitest --coverage --threshold 80` 实测报 `CACError: Unknown option '--threshold'`。详见 `Rules_Fiels/frontend-testing-rules.md` §六。
- **变异测试**：必须运行 `npm run test:mutate`（`@stryker-mutator/vitest-runner` v10，参见 T16）并确保变异通过率 ≥ 80%。
- **复用规则索引**：编码前必须检查是否存在可复用的组件/Composables/Utils，详细复用规范见 `../Rules_Fiels/frontend-business-rules.md` 第四节（FR-1 ~ FR-4）。
- **规模规则索引**：组件行数、Composable 规模、模板嵌套深度、Store 文件规模、编辑定位键契约等量化红线见 `../Rules_Fiels/frontend-business-rules.md` 第四节（FR-5 ~ FR-9）；编辑页改动还须核对 `Rules_Fiels/edit_form_contract.json` 并跑 `python scripts/check_edit_form_contract.py`。

## §2 规则索引
| 规范类型 | 文件路径 |
|:---|:---|
| 业务规范 | `../Rules_Fiels/frontend-business-rules.md` (F1-F15 + 暗色模式 + FR-1~FR-9) |
| 编辑定位键契约 | `../Rules_Fiels/edit_form_contract.json`（唯一事实来源）+ `scripts/check_edit_form_contract.py`（护栏） |
| 测试规范 | `../Rules_Fiels/frontend-testing-rules.md` (T9-T17) |

## §3 最终审计票（前端专用）

### 必填项

```markdown
[审计票-前端 - 必填项]
- 读取规范：已读 AGENTS & Rules
- 组件语法：Setup Script [√]
- 设计令牌：符合 F1-F5 [√]
- 样式隔离：scoped / 未污染全局 [√]
- 前端三项检查：type-check[√] lint[√] format:check[√]
- CT-1[√] CT-3[√] CT-5[√]
- DR-1[√] DR-5[√/豁免]
- SC-1[√] SC-3[√]
- 跨端契约：未破坏
- 红线触发：无 / [HALT]已确认
- 建议提交：是 / 否
```

### 自检项

```markdown
[审计票-前端 - 自检项]
- 测试：CT-2[√] CT-4[√] CT-6[N/A]（前端无数据库迁移，不适用）
- DRY：DR-2~DR-4[√] DR-6[√]
- 安全：SC-2[√] SC-4~SC-8[√]
- 可观测性：OC-1~OC-3[√] OC-4[~] OC-5[~] OC-6[√] OC-7[~]
- AI鲁棒性：AR-1~AR-5[√]
- AI行为：Fact-1[√]（事实基线）
- 写作风格：Style-1~Style-3[√]
- 覆盖率：整体 XX% / Store 层 XX%
```
## §4 子域规则演进协议（前端局部自适应）
本协议仅管理前端专属规范。若变更涉及跨端契约，必须上报根级。

### 4.1 自主变更范围
- 修改 F1-F5 设计令牌（色值、间距、圆角、字体）。

- 新增/废弃 Element Plus 组件封装规则。

- 调整 Pinia Store 结构或命名约定。

- 修改 Vite/TypeScript 工程化配置标准。

- 修改 FR-1~FR-7 中的前端量化阈值或复用规则。

- 调整前端测试细则 T9-T17（如新增测试目录规则、变异测试配置、代码质量检查）。

### 4.2 变更执行步骤
1. **差异分析**：对比新需求与 frontend-business-rules.md 或 frontend-testing-rules.md。

2. **影响评估**：统计受影响的 .vue / .scss / tests/ 文件数量。

3. **生成补丁**：拟定对目标文件的修改，标记 `[PATCH-FE]`。

4. **[HALT] 审批**：展示补丁内容，等待用户确认。

5. **应用与追溯**：

    - 更新文件头部版本号（如 v1.0 → v1.1）并追加变更日志。

    - 若本次修改涉及 AGENTS.md 自身流程/规则的调整，头部版本号须 +1（如 v9.0.0 → v9.1.0），并在本文件末尾"变更日志"中记录。

### 4.3 冲突上报规则
- 涉及后端 API 字段结构调整（如状态枚举值改动）→ 上报根级。

- 涉及统一响应结构变化 → 上报根级。

- 涉及全局 CSS 变量命名空间变更，可能影响其他端 → 上报根级。

## §5 变更日志
- **v9.10.0 (2026-11-28)**：FR-9 编辑定位键契约入索引——§1.1/§2 的 `FR-1~FR-7` 订正为 `FR-1~FR-9`（历史条目未同步 FR-8 的遗留一并收口），§1.3 规模索引补 FR-9 与契约表/护栏命令，§2 新增「编辑定位键契约」索引行。对应 `frontend-business-rules.md` v1.9 新增 FR-9（列表跳转键/表单模式键/store idKey/提交定位键四者登记于 `edit_form_contract.json`，E-1~E-4 护栏 + 10 表单 `[FR-9-EDIT-CASE]` 回归锚；契约表 `behaviorAsserted=true` 仅标记 5 个缺陷表单做行为/payload 断言，其余 5 个仅静态键名守护）。**§5.4 判定：不触发沙盒期（豁免立即阻断）**——落地即 0 违规、仅新增护栏不改既有阈值、红/绿夹具自证，经人工审批豁免。依据根级 §5.2，用户拍板 2026-11-28（v3 锁定决策）后应用。
- **v9.9.2 (2026-11-15)**：§1.2 样式条同步 M-07 主色单一真源（frontend-business-rules.md v1.8 §3.3）——明确主色令牌族（含 EP 桥）以 `src/styles/variables.css` 为唯一真源；原「覆盖 Element Plus 变量需集中在 `element-variables.scss`」口径限定为**非主色**变量（element-variables.scss 不含主色定义，属口径范围订正，非行为变更）。**本地命令语义一字未改**，不触发根级 §5.4 沙盒期。依据根级 §5.2，经人工审批（[HALT-1]）后应用。
- **v9.9.1 (2026-10-31)**：§1.3 同步批次1 CI 门禁口径（M-09+M-10，零生产代码）——新增「CI 强制口径」注记：`frontend-lint`/`frontend-complexity` 作业改跑 `npm run lint:ci`（`= eslint .` 检查模式，不带 `--fix`，防自动修复后静默通过），新增 `frontend-format` 作业跑 `npm run format:check`；复杂度门禁注记中过时的 `ci.yml:385-393` 行号引用移除（行号随批次漂移，改以作业名定位）。**本地命令语义一字未改**（三项检查仍为 type-check / lint / format:check，`lint` 仍带 `--fix` 供本地修复），故不触发根级 §5.4 沙盒期。配套：子模块 `package.json` 新增 `lint:ci` script。依据根级 §5.2，经人工审批（用户指令「同步相关文档」）后应用。
- **v9.9.0 (2026-10-12)**：§1.3 复杂度门禁命令勘误 + 升级为阻断级——原命令 `eslint . --ext .vue,.ts --rule "complexity: ['error', 10]"` 改为 `npm run lint`。**根因**：CLI `--rule` 不读 flat config 的 `app/complexity-exempt` override 块，会绕过豁免并对 `scripts/*.mjs`、`**/__tests__/*.spec.ts` 的非业务复杂度误报（BF-086 批5 同日双向实证：走 config = 0 误报，走 `--rule` = 5 误报）。**规则本身由 `warn` 升 `error`**（P1-4 存量清零后解除沙盒期，`eslint.config.ts:37`）；CI 的 `frontend-complexity` 作业同步撤除 step 级 `continue-on-error` 与 CLI `--rule` 覆盖，改跑 `npm run lint` 读 config（`.github/workflows/ci.yml:385-393`）。依据根级 §5.2，经人工审批后应用。
- **v9.8.0 (2026-10-05)**：§1.3 测试门禁命令勘误——`vitest --coverage --threshold 80` → `npm run test:coverage`。**根因**：vitest 4 已移除 `--threshold` CLI 参数，原命令实测报 `CACError: Unknown option '--threshold'`（exit 1），照抄即门禁假红。**阈值效力不变**：`vitest.config.ts` 的 `coverage.thresholds`（整体 80 / `src/stores/**` 90）自动强制，不达标仍判失败——**本次只修命令串，未动任何阈值**，故不触发根级 §5.4 沙盒期。历史关联：`docs/compose/specs/2026-07-06-rules-files-fix-plan.md:314` 曾挂待办想改成 vitest 3 的 `--coverage.threshold=80`（vitest 4 同样失效）且从未销项，本条为其正确取代。依据根级 §5.2，经人工审批后应用。
- **v9.7.0 (2026-09-21)**：规模规则索引同步 FR-8——`stores/*.ts`（非 `use*.ts`）规模上限 500 逻辑行（`Rules_Fiels/frontend-business-rules.md` 第四节 FR-8，guard `check_frontend_invariants.py` stores 段严格模式，无台账豁免），索引 `FR-5 ~ FR-7` → `FR-5 ~ FR-8`。依据 §4 本地自适应，经人工审批后应用。
- **v9.6.0 (2026-09-17)**：修复变异测试命令无法落地问题——`npx vitest --mutate` 依赖的 `vitest-mutant` / `@vitest/mutate` 在 npm 均不存在，经根级 §5 人工审批改用 `@stryker-mutator/vitest-runner` v10，命令改为 `npm run test:mutate`（与 frontend-testing-rules.md T16 v1.6 对齐）。

- **v9.5.1 (2026-07-13)**：审计票自检项同步根级v3.4.1，增加Fact-1（事实基线）和Style-1~Style-3（写作风格）检查行。

- **v9.5.0 (2026-07-13)**：同步根级v3.4.0，§1.1读取优先增加根级§9（AI交互与写作规范）引用。

- **v9.4.0 (2026-07-10)**：新增前端三项检查规范——`npm run type-check` / `npm run lint` / `npm run format:check`，纳入 §1.3 质量门禁，审计票增加三项检查结果行。

- **v9.3.0 (2026-07-09)**：修复 T8 ID 冲突——前端测试规则编号从 T8-T15 重编号为 T9-T16，消除与后端 T8 的重叠。

- **v9.2.0 (2026-07-09)**：修复 S-6——对齐前端测试规则编号（T13/T14 拆分为独立规则）；变异测试工具明确为 Vitest 插件，禁止引入 Stryker；审计票 CT-6[N/A] 补充不适用说明。

- **v9.1.0 (2026-07-07)**：同步根级v3.1.0，审计票增加CT-6和OC-7，OC-5标记改为[~]。

- v9.0.0 (2026-07-07): 适配根级 v3.0.0，增加安全/可观测性/AI鲁棒性契约引用；审计票扩展；增加变异测试门禁（T15）。

- v8.3.0 (2026-07-07): 新增量化阈值规范（FR-5~FR-7）及对应的复杂度门禁命令（ESLint complexity）。

- v8.2.0 (2026-07-07): 新增测试门禁与 frontend-testing-rules.md 索引；§4 追加自身版本变更追溯规则。

- v8.1.1 (2026-07-07): 初始版本，建立前端令牌约束与局部自适应协议。
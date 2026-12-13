/**
 * @file el-table 受控选中同步（差集处理单源，DR-2）
 * @module src/utils/tableSelection
 * @exports
 *   - SelectableTableApi: el-table 选中同步所需的最小结构接口
 *   - syncTableSelection: 按触发源同步勾选态（rows 全量置位 / keys 对称差）
 * @callers
 *   - components/commoncomponents/CommonList.vue（selectedKeys 受控模式）
 *   - components/asset/GroupedAssetChildTable.vue（组级三态受控模式）
 * @dependsOn
 *   - 无外部依赖（结构接口，不引入 element-plus 类型链）
 * @description
 *   背景（第6批 性能③）：两组件原以 deep watch + 每行 toggleRowSelection 全页回写，
 *   selectedKeys 每变化一次对当前页每行各调一次（页大小 × 变化频次）。本模块按
 *   触发源分流：
 *   - trigger='rows'（当前页数据替换/首屏兜底）：全量显式置位，不依赖差集推断
 *     （与既有语义一致——翻页后行对象全新，差集无从谈起）；
 *   - trigger='keys'（外部 selectedKeys 变更）：仅对 lastAppliedKeys 与期望键的
 *     对称差中「当前页可见」的行 toggleRowSelection，值未变的行零调用。
 *   跨页移除回退：对称差中存在「不在当前页的移除键」时，toggleRowSelection 无法
 *   定位未渲染行 → clearSelection() 全清（含跨页 reserve-selection 残留）后仅对
 *   当前页期望行重放；被移除键所在页在翻页时经 'rows' 全量置 false 自愈。
 *   lastAppliedKeys 为全局信念集（跨页），由调用方在 setup 作用域持有：
 *   'rows' 后本页键取实际置位结果、离页键保留旧信念；'keys' 回退路径后重置为
 *   当前页期望键；用户手动勾选（非同步窗口）经 selection-change 以实际选中行刷新。
 */

/** el-table 选中同步所需最小接口（toggleRowSelection 第三参恒传 true 跳过 selectable 判定） */
export interface SelectableTableApi {
  toggleRowSelection(row: unknown, selected?: boolean, ignoreSelectable?: boolean): void
  clearSelection(): void
}

/** 行 → 行标识键（undefined = 无行标识，不参与差集判定） */
type RowKeyOf<T> = (row: T) => string | number | undefined

/** 期望键集（String 归一）与当前页可见键集 */
interface SelectionContext {
  desired: Set<string>
  pageKeys: Set<string>
}

/** 构建同步上下文：期望键 String 归一 + 当前页可见键收集 */
function buildContext<T>(
  rows: T[],
  keys: Iterable<string | number>,
  getRowKey: RowKeyOf<T>,
): SelectionContext {
  const desired = new Set<string>()
  for (const key of keys) {
    // [BF-226] undefined 期望键不归一为 "undefined" 哨兵键（utils 零改动显式例外，[HALT] 2026-12-12 会话批准，批次 5-4）
    if (key !== undefined) desired.add(String(key))
  }

  const pageKeys = new Set<string>()
  for (const row of rows) {
    const key = getRowKey(row)
    if (key !== undefined) pageKeys.add(String(key))
  }
  return { desired, pageKeys }
}

/** 信念集原地更新：本页键取实际置位结果（期望∩本页），离页键保留旧信念 */
function updateBelief(
  lastAppliedKeys: Set<string>,
  pageKeys: Set<string>,
  desired: Set<string>,
): void {
  const nextApplied = new Set<string>()
  for (const k of lastAppliedKeys) {
    if (!pageKeys.has(k)) nextApplied.add(k)
  }
  for (const k of pageKeys) {
    if (desired.has(k)) nextApplied.add(k)
  }
  lastAppliedKeys.clear()
  for (const k of nextApplied) lastAppliedKeys.add(k)
}

/** 全量置位：逐行显式置位（含无行标识行强制 false），不依赖差集推断 */
function applyAllRows<T>(
  table: SelectableTableApi,
  rows: T[],
  ctx: SelectionContext,
  getRowKey: RowKeyOf<T>,
): void {
  for (const row of rows) {
    const key = getRowKey(row)
    table.toggleRowSelection(row, key !== undefined && ctx.desired.has(String(key)), true)
  }
}

/**
 * 跨页移除回退：存在「不在当前页的移除键」时 toggleRowSelection 无法定位未渲染行，
 * clearSelection() 全清（含跨页 reserve-selection 残留）后仅重放当前页期望行；
 * 信念重置为当前页期望键（clearSelection 已清空跨页选中态）。
 * @returns true = 已执行回退；false = 无需回退
 */
function applyOffPageRemovalFallback<T>(
  table: SelectableTableApi,
  rows: T[],
  ctx: SelectionContext,
  getRowKey: RowKeyOf<T>,
  lastAppliedKeys: Set<string>,
): boolean {
  const hasOffPageRemoval = [...lastAppliedKeys].some(
    (k) => !ctx.desired.has(k) && !ctx.pageKeys.has(k),
  )
  if (!hasOffPageRemoval) return false

  table.clearSelection()
  applyAllRows(table, rows, ctx, getRowKey)
  lastAppliedKeys.clear()
  for (const k of ctx.desired) {
    if (ctx.pageKeys.has(k)) lastAppliedKeys.add(k)
  }
  return true
}

/** 对称差最小化：仅状态实际变化的行产生调用（值未变零调用） */
function applySymmetricDiff<T>(
  table: SelectableTableApi,
  rows: T[],
  ctx: SelectionContext,
  getRowKey: RowKeyOf<T>,
  lastAppliedKeys: Set<string>,
): void {
  for (const row of rows) {
    const key = getRowKey(row)
    if (key === undefined) continue // 无行标识，无法定位，不参与差集
    const k = String(key)
    const shouldBe = ctx.desired.has(k)
    if (shouldBe !== lastAppliedKeys.has(k)) {
      table.toggleRowSelection(row, shouldBe, true)
    }
  }
}

/**
 * 同步 el-table 勾选态。
 * @param table el-table 实例（或测试桩，结构满足 SelectableTableApi 即可）
 * @param rows 当前页行数据
 * @param keys 期望选中键（外部 selectedKeys）
 * @param getRowKey 行 → 键提取（undefined = 无行标识，不参与差集）
 * @param lastAppliedKeys 上次已应用键的全局信念集（调用方持有，原地更新）
 * @param trigger 'rows'=当前页全量置位；'keys'=对称差最小化（含跨页移除回退）
 */
export function syncTableSelection<T>(
  table: SelectableTableApi,
  rows: T[],
  keys: Iterable<string | number>,
  getRowKey: RowKeyOf<T>,
  lastAppliedKeys: Set<string>,
  trigger: 'keys' | 'rows',
): void {
  const ctx = buildContext(rows, keys, getRowKey)

  if (
    trigger === 'keys' &&
    applyOffPageRemovalFallback(table, rows, ctx, getRowKey, lastAppliedKeys)
  ) {
    return
  }

  if (trigger === 'rows') {
    applyAllRows(table, rows, ctx, getRowKey)
  } else {
    applySymmetricDiff(table, rows, ctx, getRowKey, lastAppliedKeys)
  }

  updateBelief(lastAppliedKeys, ctx.pageKeys, ctx.desired)
}

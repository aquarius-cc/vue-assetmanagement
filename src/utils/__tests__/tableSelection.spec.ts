/**
 * tableSelection 测试（第6批 Step 1：受控选中差集同步单源）
 * 桩按 el-table 结构钉死（toggleRowSelection/clearSelection 调用计数与状态）
 */

import { describe, it, expect, vi } from 'vitest'
import { syncTableSelection, type SelectableTableApi } from '../tableSelection'

interface Row {
  code: string
}

/** el-table 桩：维护选中态 + 记录调用（对齐 CommonList.selection.spec 的 __sel 模式） */
function createTableStub(rows: Row[]) {
  const selected = new Set<string>()
  const calls: Array<{ row: Row; selected: boolean | undefined }> = []
  const clearSelection = vi.fn(() => selected.clear())
  const toggleRowSelection = vi.fn(
    (row: Row, shouldSelect?: boolean, _ignoreSelectable?: boolean) => {
      calls.push({ row, selected: shouldSelect })
      if (shouldSelect) selected.add(row.code)
      else selected.delete(row.code)
    },
  )
  const table: SelectableTableApi = { toggleRowSelection, clearSelection }
  return { table, selected, calls, toggleRowSelection, clearSelection, rows }
}

const getRowKey = (row: Row): string | undefined => row.code

describe('syncTableSelection', () => {
  describe("trigger='rows'（当前页全量置位）", () => {
    it('每行显式置位：期望键 true、其余 false', () => {
      const rows = [{ code: 'A' }, { code: 'B' }, { code: 'C' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set<string>()

      syncTableSelection(stub.table, rows, ['A', 'C'], getRowKey, lastApplied, 'rows')

      expect(stub.toggleRowSelection).toHaveBeenCalledTimes(3)
      expect(stub.calls).toEqual([
        { row: rows[0], selected: true },
        { row: rows[1], selected: false },
        { row: rows[2], selected: true },
      ])
      expect([...stub.selected].sort()).toEqual(['A', 'C'])
    })

    it('信念集更新为期望∩本页', () => {
      const rows = [{ code: 'A' }, { code: 'B' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set<string>()

      syncTableSelection(stub.table, rows, ['A'], getRowKey, lastApplied, 'rows')

      expect([...lastApplied]).toEqual(['A'])
    })

    it('离页键保留旧信念（跨页 reserve 态不被本页置位抹掉）', () => {
      const rows = [{ code: 'B' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set(['A']) // A 在上一页已选中

      syncTableSelection(stub.table, rows, ['B'], getRowKey, lastApplied, 'rows')

      expect([...lastApplied].sort()).toEqual(['A', 'B'])
    })

    it('无行标识（key undefined）的行强制 false', () => {
      const rows: Row[] = [{ code: 'A' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set<string>()
      const keyOf = (): undefined => undefined

      syncTableSelection(stub.table, rows, ['A'], keyOf, lastApplied, 'rows')

      expect(stub.calls).toEqual([{ row: rows[0], selected: false }])
    })

    it('期望键含 undefined 时不产生 "undefined" 哨兵键（BF-226 防御）', () => {
      // [BF-226] 模拟无类型运行时调用方：String(undefined)→"undefined" 恰与
      // 行键字面量 'undefined' 相撞 → 未加守卫时该行被误选且信念集被污染
      const rows = [{ code: 'undefined' }, { code: 'A' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set<string>()

      syncTableSelection(
        stub.table,
        rows,
        ['A', undefined as unknown as string],
        getRowKey,
        lastApplied,
        'rows',
      )

      expect(stub.calls).toEqual([
        { row: rows[0], selected: false },
        { row: rows[1], selected: true },
      ])
      expect([...lastApplied]).toEqual(['A'])
    })
  })

  describe("trigger='keys'（对称差最小化）", () => {
    it('值不变的行零调用：仅差集行被 toggle', () => {
      const rows = [{ code: 'A' }, { code: 'B' }, { code: 'C' }]
      const stub = createTableStub(rows)
      // 上轮已应用 A、C；本轮期望 A、C → 无变化
      const lastApplied = new Set(['A', 'C'])

      syncTableSelection(stub.table, rows, ['A', 'C'], getRowKey, lastApplied, 'keys')

      expect(stub.toggleRowSelection).not.toHaveBeenCalled()
      expect(stub.clearSelection).not.toHaveBeenCalled()
    })

    it("新增键 'ZC001'→'ZC001','ZC003' 恰 1 次 toggle", () => {
      const rows = [{ code: 'ZC001' }, { code: 'ZC003' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set(['ZC001'])

      syncTableSelection(stub.table, rows, ['ZC001', 'ZC003'], getRowKey, lastApplied, 'keys')

      expect(stub.toggleRowSelection).toHaveBeenCalledTimes(1)
      expect(stub.calls).toEqual([{ row: rows[1], selected: true }])
      expect([...lastApplied].sort()).toEqual(['ZC001', 'ZC003'])
    })

    it('清空选中：本页期望键各 1 次 false', () => {
      const rows = [{ code: 'A' }, { code: 'B' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set(['A', 'B'])

      syncTableSelection(stub.table, rows, [], getRowKey, lastApplied, 'keys')

      expect(stub.toggleRowSelection).toHaveBeenCalledTimes(2)
      expect(stub.calls.every((c) => c.selected === false)).toBe(true)
      expect(lastApplied.size).toBe(0)
    })

    it('跨页移除回退：clearSelection + 仅当前页期望行重放', () => {
      const rows = [{ code: 'A' }, { code: 'B' }]
      const stub = createTableStub(rows)
      // 信念含离页键 X（不在当前页）；本轮清空 → X 为离页移除键
      const lastApplied = new Set(['A', 'X'])

      syncTableSelection(stub.table, rows, [], getRowKey, lastApplied, 'keys')

      expect(stub.clearSelection).toHaveBeenCalledTimes(1)
      // 重放当前页 2 行（期望空 → 全 false）
      expect(stub.toggleRowSelection).toHaveBeenCalledTimes(2)
      expect(stub.calls.every((c) => c.selected === false)).toBe(true)
      expect(lastApplied.size).toBe(0)
    })

    it('跨页移除回退后当前页期望行重放为 true', () => {
      const rows = [{ code: 'A' }, { code: 'B' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set(['X']) // 仅离页键

      syncTableSelection(stub.table, rows, ['B'], getRowKey, lastApplied, 'keys')

      expect(stub.clearSelection).toHaveBeenCalledTimes(1)
      expect(stub.calls).toEqual([
        { row: rows[0], selected: false },
        { row: rows[1], selected: true },
      ])
      expect([...lastApplied]).toEqual(['B'])
    })

    it('离页新增键（在期望但不在当前页且不在信念）不触发回退', () => {
      const rows = [{ code: 'A' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set<string>()

      // 期望含离页键 Y：非移除键 → 不走 clearSelection 回退；
      // A 为页内新增键（desired \ lastApplied 对称差成员且本页可见）→ 恰 1 次 toggle true
      syncTableSelection(stub.table, rows, ['A', 'Y'], getRowKey, lastApplied, 'keys')

      expect(stub.clearSelection).not.toHaveBeenCalled()
      expect(stub.toggleRowSelection).toHaveBeenCalledTimes(1)
      expect(stub.calls).toEqual([{ row: rows[0], selected: true }])
      // 信念：本页 A 入信念；离页 Y 不入（store 中尚不存在，翻页时经 rows 置位）
      expect([...lastApplied]).toEqual(['A'])
    })

    it('数字键与字符串键等价归一（String 化）', () => {
      const rows = [{ code: '1' }, { code: '2' }]
      const stub = createTableStub(rows)
      const lastApplied = new Set<string>()

      syncTableSelection(stub.table, rows, [1, 2], getRowKey, lastApplied, 'keys')

      expect(stub.toggleRowSelection).toHaveBeenCalledTimes(2)
      expect(stub.calls.every((c) => c.selected === true)).toBe(true)
    })
  })
})

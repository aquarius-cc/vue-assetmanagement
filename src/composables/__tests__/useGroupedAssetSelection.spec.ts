/**
 * useGroupedAssetSelection 单元 spec（OP-07，FR-6 榜单 77 行件）
 *
 * 锚定面（消费方 useGroupedAssetList 组内组合，此处锚单元契约）：
 *   1. 组勾选 → 该组 asset_codes 全入选中集；已全选 → 仅清该组（不碰他组）
 *   2. asset_count===0 的组恒为未选（I-1：分母权威，平铺零计算）
 *   3. 半选态 = 部分成员在集但非全选
 *   4. setGroupSelection 明细反推：只动本组成员，他组留存
 *   5. toggleRowSelection / clearSelection 行级语义
 *   6. selectedGroupKeys 只列当前页全选组
 *   7. 平铺留存：summaries 整页替换后跨页选中不丢
 */
import { ref } from 'vue'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { useGroupedAssetSelection } from '@/composables/useGroupedAssetSelection'
import type { AssetGroupSummary } from '@/types/asset'

function row(group_key: string, asset_count: number, asset_codes: string[]): AssetGroupSummary {
  return { group_key, asset_count, asset_codes } as AssetGroupSummary
}

describe('useGroupedAssetSelection', () => {
  it('组勾选 → 全组入选；已全选再勾 → 仅清该组', () => {
    const sel = useGroupedAssetSelection(ref([row('g1', 2, ['A1', 'A2']), row('g2', 1, ['B1'])]))
    sel.toggleGroupSelection('g1')
    expect(sel.selectedCodes.value).toEqual(['A1', 'A2'])
    expect(sel.isGroupChecked('g1')).toBe(true)
    sel.toggleRowSelection('B1')
    sel.toggleGroupSelection('g1')
    expect(sel.selectedCodes.value).toEqual(['B1'])
    expect(sel.isGroupChecked('g2')).toBe(true)
  })

  it('asset_count===0 恒未选；未知组 toggle 无操作', () => {
    const sel = useGroupedAssetSelection(ref([row('g0', 0, [])]))
    sel.toggleGroupSelection('g0')
    expect(sel.isGroupChecked('g0')).toBe(false)
    expect(sel.isGroupIndeterminate('g0')).toBe(false)
    sel.toggleGroupSelection('no-such')
    expect(sel.selectedCodes.value).toEqual([])
  })

  it('半选态：部分成员在集但非全选', () => {
    const summaries = ref([row('g1', 2, ['A1', 'A2'])])
    const sel = useGroupedAssetSelection(summaries)
    expect(sel.isGroupIndeterminate('g1')).toBe(false)
    sel.toggleRowSelection('A1')
    expect(sel.isGroupIndeterminate('g1')).toBe(true)
    expect(sel.isGroupChecked('g1')).toBe(false)
    sel.toggleRowSelection('A2')
    expect(sel.isGroupChecked('g1')).toBe(true)
    expect(sel.isGroupIndeterminate('g1')).toBe(false)
  })

  it('setGroupSelection 明细反推：只动本组，他组留存', () => {
    const summaries = ref([row('g1', 2, ['A1', 'A2']), row('g2', 1, ['B1'])])
    const sel = useGroupedAssetSelection(summaries)
    sel.toggleGroupSelection('g2')
    sel.setGroupSelection('g1', ['A2'])
    expect(sel.selectedCodes.value.sort()).toEqual(['A2', 'B1'])
    expect(sel.isGroupChecked('g2')).toBe(true)
    expect(sel.isGroupIndeterminate('g1')).toBe(true)
  })

  it('行级 toggle 与 clearSelection', () => {
    const sel = useGroupedAssetSelection(ref([row('g1', 1, ['A1'])]))
    sel.toggleRowSelection('A1')
    expect(sel.isRowSelected('A1')).toBe(true)
    sel.toggleRowSelection('A1')
    expect(sel.isRowSelected('A1')).toBe(false)
    sel.toggleRowSelection('X1')
    expect(sel.isRowSelected('X1')).toBe(true)
    sel.clearSelection()
    expect(sel.selectedCodes.value).toEqual([])
  })

  it('selectedGroupKeys 只列当前页全选组', () => {
    const summaries = ref([row('g1', 1, ['A1']), row('g2', 1, ['B1'])])
    const sel = useGroupedAssetSelection(summaries)
    sel.toggleGroupSelection('g1')
    expect(sel.selectedGroupKeys.value).toEqual(['g1'])
  })

  it('平铺留存：整页 summaries 替换后跨页选中不丢', () => {
    const summaries = ref([row('g1', 1, ['A1'])])
    const sel = useGroupedAssetSelection(summaries)
    sel.toggleGroupSelection('g1')
    summaries.value = [row('g9', 1, ['Z9'])]
    expect(sel.isRowSelected('A1')).toBe(true)
    expect(sel.selectedGroupKeys.value).toEqual([])
  })
})

/**
 * [BF-228/6-3B] selectedCodes 整体赋值不变量（绿色不变量，非红绿题——接线前即绿）：
 * GACT 两 watch 去 deep 的前提是生产唯一调用方恒整体替换 selectedCodes（浅 watch
 * 靠引用不等捕获）；就地 mutate（push/splice/索引赋值同一数组）会破坏该前提 →
 * 信念集陈旧（BF-226 已知边界②）。本锁禁就地变更方法回潮 + 断言整体赋值形态存在，
 * 双断言稳定模式、不硬编码行号。
 *
 * ⚠️ 配套约束：useGroupedAssetSelection.ts 已豁免 stryker mutate 作用域
 * （stryker.config.json `!` 排除项，2026-12-14）——源文锁与插桩结构性冲突：
 * stryker 对 mutate 作用域文件插桩后，dry-run 中本锁读到插桩内容致正则失配
 * （CI「前端-变异测试」job 曾因此红，本地 dry-run 同形态复现后豁免修复）。
 * 勿将该文件加回 mutate 作用域，否则本锁在 stryker 下必红；文件的行为契约
 * 仍由本 spec 行为例 + 上述源文锁双守护，变异验证仅失去该文件的 mutant 生成。
 */
describe('BF-228/6-3B 源码锁（selectedCodes 整体赋值不变量）', () => {
  const specPath = expect.getState().testPath ?? ''
  const src = readFileSync(join(dirname(specPath), '..', 'useGroupedAssetSelection.ts'), 'utf8')

  it('selectedCodes.value 禁就地变更方法（push/splice 等回潮即红）', () => {
    expect(src).not.toMatch(/selectedCodes\.value\.(push|splice|unshift|pop|shift|sort|reverse)\(/)
  })

  it('selectedCodes.value 恒整体赋值形态存在（新数组/字面量/三元分支）', () => {
    expect(src).toMatch(/selectedCodes\.value\s*=\s*\[/)
    expect(src).toMatch(/selectedCodes\.value\s*=\s*\[\.\.\./)
    expect(src).toMatch(/selectedCodes\.value\s*=\s*isRowSelected/)
  })
})

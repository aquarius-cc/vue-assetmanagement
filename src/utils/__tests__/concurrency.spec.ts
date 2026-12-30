/**
 * concurrency 测试（第6批 Step 1：分批单源）
 *
 * 【BF-265 裁决②】DEFAULT_CONCURRENCY / mapWithConcurrency 两符号及其全部用例
 * 已删除（唯一消费方 DepartmentEmployeeList 根部门并发拉取改后端 include_descendants
 * 子树单查询，前端无并发映射场景）；runBatches / settleWithConcurrency 用例保留
 * （SubmitBatch 仍消费）。runBatches 用例标题中「与 mapWithConcurrency 同语义」
 * 参照系改述为「fail-fast 语义」。
 */

import { describe, it, expect, vi } from 'vitest'
import { runBatches, settleWithConcurrency } from '../concurrency'

describe('concurrency', () => {
  describe('settleWithConcurrency', () => {
    it('全批结算：失败项以 { ok: false, error } 保留在对应索引', async () => {
      const items = [{ id: 1 }, { id: 2 }, { id: 3 }]
      const failure = new Error('Failed item 2')
      const worker = vi.fn(async (item: { id: number }) => {
        if (item.id === 2) throw failure
        return item.id
      })

      const outcomes = await settleWithConcurrency(items, 2, worker)

      expect(outcomes).toHaveLength(3)
      expect(outcomes[0]).toEqual({ ok: true, value: 1 })
      expect(outcomes[1]).toEqual({ ok: false, error: failure })
      expect(outcomes[2]).toEqual({ ok: true, value: 3 })
      expect(worker).toHaveBeenCalledTimes(3)
    })

    it('失败不中断后续批次：首批全败仍执行第二批', async () => {
      const items = [1, 2, 3, 4]
      const worker = vi.fn(async (n: number) => {
        if (n <= 2) throw new Error(`boom ${n}`)
        return n
      })

      const outcomes = await settleWithConcurrency(items, 2, worker)

      expect(worker).toHaveBeenCalledTimes(4)
      expect(outcomes[0]).toEqual({ ok: false, error: expect.any(Error) })
      expect(outcomes[1]).toEqual({ ok: false, error: expect.any(Error) })
      expect(outcomes[2]).toEqual({ ok: true, value: 3 })
      expect(outcomes[3]).toEqual({ ok: true, value: 4 })
    })

    it('全部失败：每项均为 { ok: false }，索引与输入一一对应', async () => {
      const items = [1, 2]
      const worker = vi.fn(async (n: number) => {
        throw new Error(`always ${n}`)
      })

      const outcomes = await settleWithConcurrency(items, 5, worker)

      expect(outcomes.every((o) => o.ok === false)).toBe(true)
      expect(outcomes).toHaveLength(2)
    })

    it('结果索引保序：完成时序乱序不影响 outcomes 顺序', async () => {
      // 第 1 项慢、第 2 项快 → 完成时序 2 先于 1，outcomes 仍按输入索引
      const items = ['slow', 'fast']
      const worker = vi.fn(async (tag: string) => {
        await new Promise((resolve) => setTimeout(resolve, tag === 'slow' ? 20 : 1))
        return tag
      })

      const outcomes = await settleWithConcurrency(items, 2, worker)

      expect(outcomes[0]).toEqual({ ok: true, value: 'slow' })
      expect(outcomes[1]).toEqual({ ok: true, value: 'fast' })
    })
  })

  describe('runBatches', () => {
    it('stopOnError=true 为 fail-fast 语义（首批失败即抛出，后续批次不执行）', async () => {
      const failure = new Error('boom')
      const worker = vi.fn(async (n: number) => {
        if (n === 1) throw failure
        return n
      })

      await expect(runBatches([1, 2], 2, worker, true)).rejects.toBe(failure)
    })

    it('stopOnError=false 与 settleWithConcurrency 同语义（全批结算）', async () => {
      const outcomes = await runBatches([1, 2], 2, async () => 'v', false)
      expect(outcomes).toEqual([
        { ok: true, value: 'v' },
        { ok: true, value: 'v' },
      ])
    })
  })
})

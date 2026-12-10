/**
 * concurrency 测试（第6批 Step 1：分批单源）
 */

import { describe, it, expect, vi } from 'vitest'
import {
  DEFAULT_CONCURRENCY,
  runBatches,
  mapWithConcurrency,
  settleWithConcurrency,
} from '../concurrency'

describe('concurrency', () => {
  describe('DEFAULT_CONCURRENCY', () => {
    it('默认并发上限为 5', () => {
      expect(DEFAULT_CONCURRENCY).toBe(5)
    })
  })

  describe('mapWithConcurrency', () => {
    it('全部成功时结果按输入索引保序', async () => {
      const items = [1, 2, 3, 4, 5]
      const worker = vi.fn(async (n: number) => n * 2)

      const result = await mapWithConcurrency(items, 2, worker)

      expect(result).toEqual([2, 4, 6, 8, 10])
      expect(worker).toHaveBeenCalledTimes(5)
    })

    it('并发上限生效：峰值在途数不超过 limit', async () => {
      let inFlight = 0
      let peak = 0
      const items = Array.from({ length: 12 }, (_, i) => i)
      const worker = vi.fn(async (n: number) => {
        inFlight++
        peak = Math.max(peak, inFlight)
        // 微任务让出，模拟真实异步耗时
        await new Promise((resolve) => setTimeout(resolve, 1))
        inFlight--
        return n
      })

      await mapWithConcurrency(items, 3, worker)

      expect(peak).toBeLessThanOrEqual(3)
      expect(worker).toHaveBeenCalledTimes(12)
    })

    it('fail-fast：任一失败即整体抛出，后续批次不再执行', async () => {
      const items = [1, 2, 3, 4, 5, 6]
      const failure = new Error('boom')
      const worker = vi.fn(async (n: number) => {
        if (n === 2) throw failure
        return n
      })

      await expect(mapWithConcurrency(items, 2, worker)).rejects.toBe(failure)
      // 首批 [1,2] 失败即抛：第二批 [3,4] 不执行，第五项更不执行
      expect(worker).toHaveBeenCalledTimes(2)
    })

    it('空列表：worker 零调用，返回空数组', async () => {
      const worker = vi.fn()
      const result = await mapWithConcurrency([], 5, worker)
      expect(result).toEqual([])
      expect(worker).not.toHaveBeenCalled()
    })

    it('limit 非法值（0/负数/小数）按 1 处理，仍全部执行', async () => {
      const items = [1, 2, 3]
      const worker = vi.fn(async (n: number) => n)
      const result = await mapWithConcurrency(items, 0, worker)
      expect(result).toEqual([1, 2, 3])
      expect(worker).toHaveBeenCalledTimes(3)
    })
  })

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
    it('stopOnError=true 与 mapWithConcurrency 同语义（失败抛出）', async () => {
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

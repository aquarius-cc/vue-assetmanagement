/**
 * requestSequence 测试（第6批 Step 1：序号守卫工厂）
 */

import { describe, it, expect } from 'vitest'
import { createRequestSequence } from '../requestSequence'

describe('createRequestSequence', () => {
  it('next 单调递增： successive 调用序号 +1', () => {
    const seq = createRequestSequence()
    expect(seq.next()).toBe(1)
    expect(seq.next()).toBe(2)
    expect(seq.next()).toBe(3)
  })

  it('isCurrent 仅最新序号为真', () => {
    const seq = createRequestSequence()
    const first = seq.next()
    expect(seq.isCurrent(first)).toBe(true)

    seq.next() // 新请求取代
    expect(seq.isCurrent(first)).toBe(false)
  })

  it('初始状态：仅哨兵 0 为「当前」（调用方只会捕获 next() 的 ≥1 序号）', () => {
    const seq = createRequestSequence()
    // 0 = 尚无请求发出（哨兵），与 usePagedList [M-14] 内联范式初值一致；
    // 调用方恒以 next() 捕获 ≥1 序号后再判定，0 永不被捕获
    expect(seq.isCurrent(0)).toBe(true)
    expect(seq.isCurrent(1)).toBe(false)
  })

  it('invalidate 使全部已捕获序号过期', () => {
    const seq = createRequestSequence()
    const a = seq.next()
    const b = seq.next()

    seq.invalidate()

    expect(seq.isCurrent(a)).toBe(false)
    expect(seq.isCurrent(b)).toBe(false)
  })

  it('invalidate 后新请求序号仍为当前（守卫可复用）', () => {
    const seq = createRequestSequence()
    seq.next()
    seq.invalidate()

    const after = seq.next()
    expect(seq.isCurrent(after)).toBe(true)
  })

  it('竞态范式：旧响应迟到不覆盖新结果（模拟 DepartmentEmployeeList 场景）', async () => {
    const seq = createRequestSequence()
    let state = 'initial'

    const load = async (delay: number, value: string) => {
      const mySeq = seq.next()
      await new Promise((resolve) => setTimeout(resolve, delay))
      if (!seq.isCurrent(mySeq)) return // 过期响应：跳过写回
      state = value
    }

    // A 慢（30ms）、B 快（1ms）：B 先完成写回，A 后到被守卫拦截
    const promiseA = load(30, 'A')
    const promiseB = load(1, 'B')
    await Promise.all([promiseA, promiseB])

    expect(state).toBe('B')
  })

  it('卸载失效范式：invalidate 后在途响应全部丢弃', async () => {
    const seq = createRequestSequence()
    let writes = 0

    const load = async () => {
      const mySeq = seq.next()
      await new Promise((resolve) => setTimeout(resolve, 5))
      if (!seq.isCurrent(mySeq)) return
      writes++
    }

    const pending = load()
    seq.invalidate() // 模拟 onBeforeUnmount
    await pending

    expect(writes).toBe(0)
  })
})

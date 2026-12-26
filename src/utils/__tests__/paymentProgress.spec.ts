/**
 * @file paymentProgress 纯函数单测（BF-261 3-5-1 反解分母，DR-4）
 *
 * 锁定后端恒等式 `amount_paid + amount_unpaid ≡ ceiling` 的前端反解口径：
 * 结算三态自动切换分母 / 超付（unpaid<0 仍得原 ceiling）/ 无上限（ceiling 未录入
 * → 和为 0 → 进度 0）/ 小数精度（两位小数防浮点尾差）。
 *
 * 后端依据：payment_record.py:88-101 calculate_amount_unpaid = (ceiling or 0) - paid。
 */
import { describe, it, expect } from 'vitest'
import { resolvePaymentCeiling, calcPaymentPercentage } from '../paymentProgress'

describe('resolvePaymentCeiling（反解分母 = paid + unpaid 恒等式）', () => {
  it('常规合同：paid + unpaid 反解 contract_amount', () => {
    // contract_amount=10000，已付 4000 → unpaid=6000 → 反解 ceiling=10000
    expect(resolvePaymentCeiling(4000, 6000)).toBe(10000)
  })

  it('结算三态：结算价作分母（settlemented_price=8000，paid=3000 → unpaid=5000 → 反解 8000）', () => {
    // 结算态后端 ceiling=settlemented_price，unpaid=8000-3000=5000，反解恒等式不受影响
    expect(resolvePaymentCeiling(3000, 5000)).toBe(8000)
  })

  it('超付：unpaid<0 仍得原 ceiling（paid=12000，unpaid=-2000 → ceiling=10000）', () => {
    expect(resolvePaymentCeiling(12000, -2000)).toBe(10000)
  })

  it('无上限：ceiling 未录入（后端 ceiling or 0 → unpaid=-paid）→ 和为 0', () => {
    // contract_amount=None → 后端 unpaid = 0 - paid = -paid
    expect(resolvePaymentCeiling(5000, -5000)).toBe(0)
    expect(resolvePaymentCeiling(0, 0)).toBe(0)
  })

  it('小数精度：两位小数防浮点尾差（0.1+0.2 类）', () => {
    // 0.1 + 0.2 在浮点下 = 0.30000000000000004，反解须归一 0.3
    expect(resolvePaymentCeiling(0.1, 0.2)).toBe(0.3)
    expect(resolvePaymentCeiling('100.10', '50.55')).toBe(150.65)
  })

  it('字符串金额与缺失字段归一（Number(...) || 0 口径）', () => {
    expect(resolvePaymentCeiling('4000', '6000')).toBe(10000)
    expect(resolvePaymentCeiling(undefined, undefined)).toBe(0)
    expect(resolvePaymentCeiling(null, null)).toBe(0)
    expect(resolvePaymentCeiling('', '')).toBe(0)
  })
})

describe('calcPaymentPercentage（进度封顶 100，分母 ≤ 0 返回 0）', () => {
  it('常规进度：paid/ceiling * 100', () => {
    expect(calcPaymentPercentage(4000, 6000)).toBe(40)
    expect(calcPaymentPercentage(2500, 7500)).toBe(25)
  })

  it('封顶 100：超付不显示超 100（paid=12000，ceiling=10000 → 100）', () => {
    expect(calcPaymentPercentage(12000, -2000)).toBe(100)
  })

  it('无上限：分母 0 → 进度 0（与后端 ceiling or 0 语义对齐）', () => {
    expect(calcPaymentPercentage(5000, -5000)).toBe(0)
    expect(calcPaymentPercentage(0, 0)).toBe(0)
  })

  it('零已付：进度 0', () => {
    expect(calcPaymentPercentage(0, 10000)).toBe(0)
  })

  it('小数精度进度：两位小数分母下比例正确', () => {
    // ceiling=150.65，paid=75.325 → 50%
    expect(calcPaymentPercentage(75.325, 75.325)).toBe(50)
  })

  it('字符串金额与缺失字段归一', () => {
    expect(calcPaymentPercentage('4000', '6000')).toBe(40)
    expect(calcPaymentPercentage(undefined, undefined)).toBe(0)
  })
})

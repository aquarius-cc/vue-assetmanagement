/**
 * @file 付款进度纯函数单源（BF-261 3-5-1 反解分母，DR-4）
 * @module src/utils/paymentProgress
 * @exports
 *   - resolvePaymentCeiling: 付款上限反解（amount_paid + amount_unpaid 恒等式）
 *   - calcPaymentPercentage: 付款进度百分比（封顶 100）
 * @callers
 *   - components/componentsdetails/detils/ContractPaymentRecord.vue
 * @dependsOn
 *   - 无（纯函数，零依赖，可独立单测）
 */

/**
 * 付款上限反解（后端恒等式单源对齐，DR-4）。
 *
 * 后端 `calculate_amount_unpaid`（payment_record.py:88-101）：
 *   amount_unpaid = (ceiling or 0) - amount_paid
 * 故 `amount_paid + amount_unpaid ≡ ceiling` 是后端已下发的权威恒等式——
 * 前端反解分母即得与后端结算三态完全一致的口径，无需后端新增 payment_ceiling
 * 响应字段（零契约变更，不触 §1.3）。
 *
 * 边界覆盖：
 * - 结算三态自动切换分母（ceiling 随 contract_status/settlemented_price 变化，
 *   但 paid+unpaid 恒等式不受影响，反解天然跟随）；
 * - 超付（amount_unpaid < 0）：paid + unpaid 仍得原 ceiling；
 * - 无上限（ceiling 未录入，后端 ceiling or 0 → unpaid = -paid）：和为 0 → 进度 0；
 * - 字段缺失/非数值：Number(...) || 0 归一（与组件既有 computed 口径一致）。
 *
 * @param amountPaid 已支付金额（number | string | undefined | null）
 * @param amountUnpaid 未支付金额（number | string | undefined | null）
 * @returns 付款上限（反解分母）；恒等式不成立时回退 0
 */
export function resolvePaymentCeiling(
  amountPaid: number | string | undefined | null,
  amountUnpaid: number | string | undefined | null,
): number {
  const paid = Number(amountPaid) || 0
  const unpaid = Number(amountUnpaid) || 0
  // 后端恒等式：paid + unpaid ≡ ceiling（两位小数口径，防浮点尾差）
  return Math.round((paid + unpaid) * 100) / 100
}

/**
 * 付款进度百分比（封顶 100，分母 ≤ 0 返回 0）。
 *
 * 口径与组件既有 paymentPercentage 一致：分母（反解 ceiling）≤ 0 时进度 0
 * （无上限合同进度恒 0，与后端 ceiling or 0 语义对齐）；进度封顶 100（超付
 * 不显示负进度或超 100）。
 *
 * @param amountPaid 已支付金额
 * @param amountUnpaid 未支付金额
 * @returns 进度百分比（0-100）
 */
export function calcPaymentPercentage(
  amountPaid: number | string | undefined | null,
  amountUnpaid: number | string | undefined | null,
): number {
  const ceiling = resolvePaymentCeiling(amountPaid, amountUnpaid)
  if (ceiling <= 0) return 0
  const paid = Number(amountPaid) || 0
  return Math.min((paid / ceiling) * 100, 100)
}

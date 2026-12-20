/**
 * @file 请求序号守卫（竞态守卫范式单源）
 * @module src/utils/requestSequence
 * @exports
 *   - createRequestSequence: 创建序号守卫（next/isCurrent/invalidate）
 * @callers
 *   - components/componentsdetails/components/DepartmentEmployeeList（第6批 性能①）
 * @dependsOn
 *   - 无外部依赖
 * @description
 *   范式同 usePagedList [M-14] / createEntityStore listRequestSeq：并发请求场景下
 *   仅最新序号的响应可写状态，丢弃慢响应防止覆盖新数据。
 *   §5.2 决策（第6批）：存量 9 处内联序号（6 composable + 3 store）登记 C 区豁免，
 *   各文件下次功能改动时顺带迁移；本工厂为新增代码的唯一范式。
 *   2026-12-20 账实同步：现 8 处（5 composable + 3 store，useNotification.ts 守卫经
 *   S12/B-32 收敛消项），迁移触发条件不变；本工厂仍为新增代码唯一范式。
 *   生命周期（何时 invalidate）归调用方——本工厂不注入 onBeforeUnmount 等钩子。
 */

/** 序号守卫实例：单调递增序号 + 当前判定 + 主动失效 */
export interface RequestSequence {
  /** 取新序号（调用方在发起请求时捕获，响应结算时经 isCurrent 判定） */
  next: () => number
  /** 判定捕获的序号是否仍为最新 */
  isCurrent: (seq: number) => boolean
  /** 主动失效全部在途响应（序号 +1，使已捕获序号全部过期） */
  invalidate: () => void
}

/**
 * 创建请求序号守卫。
 * @example
 * ```ts
 * const seq = createRequestSequence()
 * const load = async () => {
 *   const mySeq = seq.next()
 *   const data = await fetchSomething()
 *   if (!seq.isCurrent(mySeq)) return // 过期响应：跳过状态写回
 *   state.value = data
 * }
 * onBeforeUnmount(() => seq.invalidate())
 * ```
 */
export function createRequestSequence(): RequestSequence {
  let seq = 0
  return {
    next: () => ++seq,
    isCurrent: (s: number) => s === seq,
    invalidate: () => {
      seq++
    },
  }
}

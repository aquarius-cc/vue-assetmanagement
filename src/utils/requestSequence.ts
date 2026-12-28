/**
 * @file 请求序号守卫（竞态守卫范式单源）
 * @module src/utils/requestSequence
 * @exports
 *   - createRequestSequence: 创建序号守卫（next/isCurrent/invalidate）
 * @callers
 *   - components/componentsdetails/components/DepartmentEmployeeList（第6批 性能①）
 *   - composables/usePagedList（[M-14] 范式出处）
 *   - composables/useExportableAssets（[M-39]）
 *   - composables/useGroupedAssetList（[M-22]）
 *   - composables/usePaginationSearchState（[I-8] 双入口共享）
 *   - composables/useSuggestionFetcher（[BF-095/M-9]）
 *   - composables/useFormLinkage（[C-21] blurSeq 竞态守卫迁移，2026-12-28）
 *   - stores/notificationStore（[M-32]）
 *   - stores/createEntityStore（[I-8] 工厂级 + silent 豁免）
 *   - stores/auditLogStore（[M-17]）
 *   - stores/dashboard（[M-10] C-21 补漏迁移，2026-12-27）
 * @dependsOn
 *   - 无外部依赖
 * @description
 *   范式同 usePagedList [M-14] / createEntityStore listRequestSeq：并发请求场景下
 *   仅最新序号的响应可写状态，丢弃慢响应防止覆盖新数据。
 *   C-21 收口（2026-12-24）：存量 8 处内联序号（5 composable + 3 store）已全量迁移至本工厂，
 *   守卫面 8→0，本工厂为唯一范式；AST 护栏 src/__tests__/requestSequenceSingleSource.spec.ts
 *   防回潮（断言 a 零内联模式 + 断言 b 工厂实例恰 1）。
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

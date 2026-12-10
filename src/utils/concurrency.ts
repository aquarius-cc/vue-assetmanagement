/**
 * @file 通用并发分批执行工具（分批循环单源，DR-2）
 * @module src/utils/concurrency
 * @exports
 *   - DEFAULT_CONCURRENCY: 默认并发上限
 *   - BatchOutcome: 单项结算结果（ok 判别联合）
 *   - runBatches: 固定大小分批执行（单源分批循环）
 *   - mapWithConcurrency: fail-fast 保序映射（Promise.all 等价语义）
 *   - settleWithConcurrency: 全批结算（错误收集为 Outcome）
 * @callers
 *   - utils/SubmitBatch（批量创建失败收集）
 *   - components/componentsdetails/components/DepartmentEmployeeList（根部门并发拉取）
 * @dependsOn
 *   - 无外部依赖
 * @description
 *   背景（第6批 性能①/G-④）：SubmitBatch 与 DepartmentEmployeeList 各自维护一份
 *   「分批 for + Promise.all」循环，且根部门路径无并发上限。本模块收口为单源：
 *   固定大小分批、批内 Promise.all/Promise.allSettled、结果按输入索引保序。
 *   stopOnError=true 时首批失败即抛（与 Promise.all 语义一致，调用方无需感知
 *   批结构）；false 时全批结算，失败项以 { ok: false, error } 形态保留索引。
 */

/** 默认并发上限（与 SubmitBatch 既有 concurrency 默认值一致） */
export const DEFAULT_CONCURRENCY = 5

/** 单项结算结果：成功携带 value，失败携带原始 error（不转字符串，调用方自取） */
export type BatchOutcome<T> = { ok: true; value: T } | { ok: false; error: unknown }

/**
 * 固定大小分批执行（单源分批循环）。
 * 每批 limit 项、批内并发、结果按输入索引保序回填。
 * @param items 输入列表
 * @param limit 并发上限（<1 或非整数按 1 处理）
 * @param worker 单项处理函数
 * @param stopOnError true=fail-fast（首批失败即抛，结果不保留）；false=全批结算
 * @returns 与 items 等长的 Outcome 数组（stopOnError=true 且无失败时）
 */
export async function runBatches<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
  stopOnError: boolean,
): Promise<BatchOutcome<R>[]> {
  const batchSize = Math.max(1, Math.floor(limit) || 1)
  const outcomes: BatchOutcome<R>[] = new Array(items.length)

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)
    if (stopOnError) {
      // fail-fast：与 Promise.all 语义一致——首个失败（按时间序）立即抛出，
      // 先前批次结果随异常丢弃，在途请求不再写回（调用方以序号守卫兜底）
      const values = await Promise.all(batch.map((item) => worker(item)))
      values.forEach((value, offset) => {
        outcomes[i + offset] = { ok: true, value }
      })
    } else {
      // 全批结算：失败不中断后续批次，error 原样保留（调用方经 extractErrorMessage 等归一）
      const settled = await Promise.allSettled(batch.map((item) => worker(item)))
      settled.forEach((result, offset) => {
        outcomes[i + offset] =
          result.status === 'fulfilled'
            ? { ok: true, value: result.value }
            : { ok: false, error: result.reason }
      })
    }
  }

  return outcomes
}

/**
 * 并发上限受控的保序映射（fail-fast）。
 * 任一失败即整体抛出——与既有 Promise.all 调用方语义完全一致。
 * @param items 输入列表
 * @param limit 并发上限
 * @param worker 单项处理函数
 * @returns 与 items 等长的结果数组（全部成功时）
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const outcomes = await runBatches(items, limit, worker, true)
  return outcomes.map((outcome) => {
    // 不可达分支：fail-fast 已在 runBatches 内抛出，此处仅作类型收窄
    if (!outcome.ok) throw outcome.error
    return outcome.value
  })
}

/**
 * 并发上限受控的全批结算（错误收集）。
 * 全部批次执行完毕后返回，失败项以 { ok: false, error } 保留在对应索引。
 * @param items 输入列表
 * @param limit 并发上限
 * @param worker 单项处理函数
 * @returns 与 items 等长的 Outcome 数组（索引序，不随完成时序重排）
 */
export async function settleWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<BatchOutcome<R>[]> {
  return runBatches(items, limit, worker, false)
}

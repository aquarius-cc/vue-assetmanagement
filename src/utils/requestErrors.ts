/**
 * @file 请求错误分类工具（DR-4 唯一来源，request/tokenRefresh/stores/auth 共用）
 * @module utils/requestErrors
 * @exports
 *   - isRequestCanceled: 主动取消判定（CanceledError/取消信号）
 *   - isTransientError: 瞬时错误判定（网络/429/5xx，排除主动取消）
 *   - classifyAuthFailure: 认证失败三态分类（canceled/transient/terminal，BF-228/6-1）
 */
import { isAxiosError } from 'axios'

/**
 * 主动取消的请求（AbortController/超时取消/组件卸载取消）：
 * 无响应但**不是**瞬时故障——不应触发重试链或「网络异常」提示。
 *
 * 取消信号双判（与 axios `isCancel` 语义一致）：`code === 'ERR_CANCELED'`（CanceledError
 * 标准码）或 `__CANCEL__ === true`（axios 取消标志，即 isCancel 的判定依据）。
 * 此处**内联** __CANCEL__ 判定而非 `import { isCancel }`：仓库内多个测试对 axios 做
 * 部分 mock（仅提供 isAxiosError），isCancel 内联可解除该脆弱耦合、零语义损失。
 */
export function isRequestCanceled(error: unknown): boolean {
  if (!isAxiosError(error)) return false
  return error.code === 'ERR_CANCELED' || (error as { __CANCEL__?: boolean }).__CANCEL__ === true
}

/**
 * 瞬时错误（可重试，不销毁会话）：
 *   - 无响应（网络断开/超时）
 *   - HTTP 429（限流）
 *   - HTTP >= 500（服务器错误）
 * 主动取消（isRequestCanceled）先行短路排除。
 */
export function isTransientError(error: unknown): boolean {
  if (isRequestCanceled(error)) return false
  return (
    isAxiosError(error) &&
    (!error.response || error.response.status === 429 || error.response.status >= 500)
  )
}

/**
 * 认证失败三态分类（BF-228/6-1，R1 收口；BF-225 边界①）：
 *   - 'canceled'：主动取消（isRequestCanceled 双判）——非故障，不触发重试/登出
 *   - 'transient'：瞬时故障（无响应/429/5xx）——保留会话，可重试
 *   - 'terminal'：终态失效（4xx 非 429 / 非 Axios / 非对象）——已登出，不重试
 * 优先级 canceled → transient → terminal（取消短路先行，与 isTransientError 同源）。
 * 组合既有两函数、不复制判定逻辑（DR-1）；auth.ts handleAuthFailure 以
 * `classifyAuthFailure(error) === 'transient'` 取布尔，与旧 isTransientError 返回值
 * 逐位一致（三守卫点 guards.ts:176/201/260 布尔契约不动）。
 */
export type AuthFailureKind = 'canceled' | 'transient' | 'terminal'

export function classifyAuthFailure(error: unknown): AuthFailureKind {
  if (isRequestCanceled(error)) return 'canceled'
  return isTransientError(error) ? 'transient' : 'terminal'
}

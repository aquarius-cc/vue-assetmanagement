/**
 * @file 错误处理工具函数，从 catch 块中提取后端错误消息并展示用户友好提示
 * @module src/utils/errorHandler
 * @exports
 *   - getErrorMessage: 从错误对象提取可读错误消息
 *   - getAxiosStatus: 从错误对象提取 HTTP 状态码
 *   - getAxiosResponseData: 从错误对象提取 Axios 响应数据
 *   - formatFieldErrors: 字段级错误格式化为 `field: text | field2: text2`
 *   - extractFieldError: 提取首条字段级错误（去字段前缀）
 *   - showErrorMessage: 统一错误提示（ElMessage.error）
 * @callers
 *   - views/system/AuthUserManage
 * @dependsOn
 *   - axios (isAxiosError)
 *   - element-plus (ElMessage)
 */

import { isAxiosError, type AxiosError } from 'axios'
import { ElMessage } from 'element-plus'
import { logError } from '@/utils/logger'

/**
 * 嵌套错误值递归展开为 `路径: 首条消息`（DRF 3.18 起 many=True 错误为 index-keyed dict）。
 * 自 api/request.ts 迁入，行为逐字不变（DR-4 工具归一）。
 */
function flattenFieldMsgs(key: string, value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    out.push(`${key}: ${String(value[0])}`)
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
      flattenFieldMsgs(`${key}.${childKey}`, childValue, out)
    }
    return
  }
  out.push(`${key}: ${String(value)}`)
}

/**
 * 字段级错误格式化：data 键下 `{field: msgs}` → `field: text | field2: text2`。
 * 自 api/request.ts 迁入，行为逐字不变（DR-4 工具归一）。
 */
export function formatFieldErrors(fieldErrors: unknown): string | null {
  if (!fieldErrors || typeof fieldErrors !== 'object' || Array.isArray(fieldErrors)) return null
  const entries = Object.entries(fieldErrors as Record<string, unknown>)
  if (entries.length === 0) return null
  const parts: string[] = []
  for (const [field, msgs] of entries) flattenFieldMsgs(field, msgs, parts)
  return parts.length > 0 ? parts.join(' | ') : null
}

/**
 * 提取首条字段级错误并去掉 `字段: ` 前缀，用于单字段精确提示。
 * 兼容数组、嵌套（many=True index dict）、`password`/`old_password` 等任意键。
 */
export function extractFieldError(fieldErrors: unknown): string | null {
  if (!fieldErrors || typeof fieldErrors !== 'object' || Array.isArray(fieldErrors)) return null
  const parts: string[] = []
  for (const [field, msgs] of Object.entries(fieldErrors as Record<string, unknown>)) {
    flattenFieldMsgs(field, msgs, parts)
    if (parts.length > 0) break
  }
  if (parts.length === 0) return null
  const first = parts[0]
  const idx = first.indexOf(': ')
  return idx >= 0 ? first.slice(idx + 2) : first
}

/**
 * [M-21/S6] 组件/视图层统一错误类型守卫（唯一入口）。
 * 必须是类型谓词（err is AxiosError）：消费方的 err.response?.status / .data
 * 依赖此收窄；改成 boolean 返回会让 npm run type-check 在 .vue 上报 unknown 错。
 * data 显型为 { message?: string }：未带泛型的 AxiosError 会把 data 收窄为 {},
 * 使既有 `.data?.message` 调用点报 TS2339；其余字段访问按 D6 口径走
 * getAxiosResponseData（响应体形状不入守卫签名）。
 */
export function isApiError(err: unknown): err is AxiosError<{ message?: string }> {
  return isAxiosError(err)
}

/**
 * 从错误对象中提取可读的错误消息
 * @param err 捕获的错误对象
 * @param fallback 兜底错误消息
 * @returns 可读的错误消息字符串
 */
export function getErrorMessage(err: unknown, fallback: string): string {
  if (isAxiosError(err)) {
    return err.response?.data?.message || fallback
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return fallback
}

/**
 * 从错误对象中提取 HTTP 状态码
 * @param err 捕获的错误对象
 * @returns HTTP 状态码，非 Axios 错误返回 0
 */
export function getAxiosStatus(err: unknown): number {
  if (isAxiosError(err)) {
    return err.response?.status ?? 0
  }
  return 0
}

/**
 * 从错误对象中提取 Axios 响应数据
 * @param err 捕获的错误对象
 * @returns 响应数据对象，非 Axios 错误返回 null
 */
export function getAxiosResponseData(err: unknown): Record<string, unknown> | null {
  if (isAxiosError(err)) {
    return (err.response?.data as Record<string, unknown>) ?? null
  }
  return null
}

/**
 * 统一的错误提示函数
 * 从 catch 块中提取后端错误消息并以 ElMessage.error 展示
 * @param err 捕获的错误对象
 * @param fallback 兜底错误消息
 */
export function showErrorMessage(err: unknown, fallback: string): void {
  logError('utils/errorHandler', fallback, err)
  ElMessage.error(getErrorMessage(err, fallback))
}

/**
 * [M-RC-09] 调用方错误提示单出口（双轨契约的唯一实现，DR-4）。
 *
 * 判据推导（写死，勿改）：
 * - AxiosError → 响应拦截器（request.ts）对非 401 的 status / 无响应 / 配置错误
 *   三分支均已弹 toast，此处只 logError 补上下文，绝不二次弹窗；
 * - 非 AxiosError（含 unwrapResponse 在 code!==0 时抛出的 `new Error(res.message)`、
 *   本地构造的 Error）→ 拦截器未处理，由本函数弹一次，业务消息优先。
 *
 * @param err 捕获的错误对象
 * @param fallback 非 AxiosError 时的兜底文案
 */
export function notifyCallerError(err: unknown, fallback: string): void {
  if (isAxiosError(err)) {
    logError('utils/errorHandler', `${fallback}（AxiosError 已由拦截器提示）`, err)
    return
  }
  ElMessage.error(getErrorMessage(err, fallback))
}

/**
 * @file 网络连通性测试模块，提供后端连通性检测功能（仅用于开发调试）
 * @module api/network
 * @exports
 *   - networkAPI.diagnose: 单次探测登录端点，返回结构化诊断结果（五态）
 * @callers
 *   - stores/networkStore: 网络连通性检测状态管理（testNetwork 聚合）
 * @dependsOn
 *   - api/request.ts: 使用 get 函数（同源相对路径，经 Vite 代理，无 CORS）
 */

import { get } from '@/api/request'

/** 探测结论：与具体 HTTP 状态解耦，供 store 层单源映射两份语义报告 */
export type DiagnoseKind =
  | 'ok' // 2xx 或 405：端点存在且可达
  | 'throttled' // 429：限流命中，端点仍活着
  | 'route-missing' // 404：API 前缀/路由不匹配
  | 'server-error' // 其它有状态码（5xx / 4xx 非上述）：后端故障
  | 'unreachable' // 无状态码：断网 / 代理不可达

export interface DiagnoseResult {
  /** HTTP 状态码；无响应（unreachable）时为 undefined */
  status?: number
  kind: DiagnoseKind
}

/**
 * 探测登录端点的可达性。
 *
 * 设计要点（BF/联调收口）：
 * - 走 request.get 相对路径 → 同源 Vite 代理，消除 VITE_SERVER_URL 直连引发的 CORS；
 * - 探测 GET /auth/login/：后端 DRF 返回 405（Allow: POST, OPTIONS），恰好证明端点存在；
 *   405 不触发 LoginRateThrottle 的凭据校验、不消耗真实用户桶；
 * - silentErrors=[405,429]：这两类是"预期成功信号"，抑制全局错误 toast；
 *   silentNetworkErrors=true：断网时抑制"请求无响应"toast，诊断报告自身已表达；
 * - 不使用 isAxiosError 判定：axios 版本差异下守卫形态不稳，改用结构化窄化断言读取 status。
 */
async function diagnose(): Promise<DiagnoseResult> {
  try {
    await get('/auth/login/', undefined, {
      silentErrors: [405, 429],
      silentNetworkErrors: true,
    })
    // 2xx 理论上不会出现在该端点（GET 恒 405），但兜底判 ok
    return { kind: 'ok' }
  } catch (error: unknown) {
    // 结构化窄化：不依赖 isAxiosError，直接从 error.response.status 读取
    const status = (error as { response?: { status?: number } }).response?.status
    if (typeof status !== 'number') return { kind: 'unreachable' }

    if (status === 405) return { status, kind: 'ok' }
    if (status === 429) return { status, kind: 'throttled' }
    if (status === 404) return { status, kind: 'route-missing' }
    return { status, kind: 'server-error' }
  }
}

export const networkAPI = { diagnose }

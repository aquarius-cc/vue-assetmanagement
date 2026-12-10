/**
 * @file 网络连通性测试 Store — 单次探测 + 五态单源映射（仅用于开发调试）
 * @module stores/networkStore
 * @exports
 *   - useNetworkStore.testNetwork: 调用 diagnose() 一次，派生 connection/login 两份语义报告
 * @callers
 *   - views/LogIn.vue: 登录前连通性预检
 * @dependsOn
 *   - api/network: diagnose（单一探测，同源代理）
 */

import { defineStore } from 'pinia'
import { networkAPI, type DiagnoseKind, type DiagnoseResult } from '@/api/network'

/** 单条报告（与 LogIn.vue 消费形态一致：status + message） */
export interface DiagnosticReport {
  status: 'success' | 'error'
  message: string
}

export interface NetworkDiagnosis {
  connection: DiagnosticReport
  login: DiagnosticReport
}

/**
 * 五态 → 两份语义报告的唯一映射（DR-1：不写第二份分支判断）。
 *
 * - ok(2xx/405)       : 后端可达 + 登录端点存在
 * - throttled(429)    : 后端可达 + 端点存在（限流命中，提示匿名桶 1 分钟）
 * - route-missing(404): 后端仍可达（有 HTTP 响应），但登录端点前缀/路由不匹配
 * - server-error(5xx) : 后端故障，两项皆失败
 * - unreachable       : 网络层不可达，两项皆失败
 */
const REPORT_MAP: Readonly<Record<DiagnoseKind, (result: DiagnoseResult) => NetworkDiagnosis>> = {
  ok: () => ({
    connection: { status: 'success', message: '后端 API 可达' },
    login: { status: 'success', message: '登录端点存在且可访问' },
  }),
  throttled: (result) => ({
    connection: { status: 'success', message: '后端 API 可达' },
    login: {
      status: 'success',
      message: `登录端点存在（当前触发限流 HTTP ${result.status ?? 429}，匿名额度约 1 分钟后恢复）`,
    },
  }),
  'route-missing': (result) => ({
    connection: { status: 'success', message: '后端 API 可达（收到 HTTP 响应）' },
    login: {
      status: 'error',
      message: `登录端点未找到（HTTP ${result.status ?? 404}）：检查 VITE_API_BASE_URL 前缀与后端路由`,
    },
  }),
  'server-error': (result) => ({
    connection: { status: 'error', message: `后端返回 HTTP ${result.status ?? 500}，疑似服务故障` },
    login: { status: 'error', message: `后端返回 HTTP ${result.status ?? 500}，登录接口不可用` },
  }),
  unreachable: () => ({
    connection: {
      status: 'error',
      message: '无法连接后端：检查 runserver 是否启动、VITE_API_TARGET 是否指向正确地址',
    },
    login: { status: 'error', message: '无法连接后端，登录接口不可用' },
  }),
}

export const useNetworkStore = defineStore('network', () => {
  /**
   * 单次诊断：调用 diagnose() 一次，从同一结果派生两份语义报告。
   * 不重试、不竞态——一次点击一次探测，最小化匿名限流桶消耗。
   */
  async function testNetwork(): Promise<NetworkDiagnosis> {
    const result = await networkAPI.diagnose()
    return REPORT_MAP[result.kind](result)
  }

  return { testNetwork }
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { DiagnoseResult } from '@/api/network'

const mockDiagnose = vi.hoisted(() => vi.fn())

vi.mock('@/api/network', () => ({ networkAPI: { diagnose: mockDiagnose } }))

import { useNetworkStore, type NetworkDiagnosis } from '../networkStore'

type ReportCase = [string, DiagnoseResult, NetworkDiagnosis]

const cases: ReportCase[] = [
  [
    'ok',
    { kind: 'ok' },
    {
      connection: { status: 'success', message: '后端 API 可达' },
      login: { status: 'success', message: '登录端点存在且可访问' },
    },
  ],
  [
    'throttled',
    { status: 429, kind: 'throttled' },
    {
      connection: { status: 'success', message: '后端 API 可达' },
      login: {
        status: 'success',
        message: '登录端点存在（当前触发限流 HTTP 429，匿名额度约 1 分钟后恢复）',
      },
    },
  ],
  [
    'route-missing',
    { status: 404, kind: 'route-missing' },
    {
      connection: { status: 'success', message: '后端 API 可达（收到 HTTP 响应）' },
      login: {
        status: 'error',
        message: '登录端点未找到（HTTP 404）：检查 VITE_API_BASE_URL 前缀与后端路由',
      },
    },
  ],
  [
    'server-error',
    { status: 503, kind: 'server-error' },
    {
      connection: { status: 'error', message: '后端返回 HTTP 503，疑似服务故障' },
      login: { status: 'error', message: '后端返回 HTTP 503，登录接口不可用' },
    },
  ],
  [
    'unreachable',
    { kind: 'unreachable' },
    {
      connection: {
        status: 'error',
        message: '无法连接后端：检查 runserver 是否启动、VITE_API_TARGET 是否指向正确地址',
      },
      login: { status: 'error', message: '无法连接后端，登录接口不可用' },
    },
  ],
]

describe('NetworkStore.testNetwork', () => {
  let store: ReturnType<typeof useNetworkStore>

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useNetworkStore()
    mockDiagnose.mockReset()
  })

  it('store 的唯一标识应为 network', () => {
    expect(store.$id).toBe('network')
  })

  it.each(cases)('%s 态只调用一次 diagnose 并映射为两份报告', async (_kind, result, expected) => {
    mockDiagnose.mockResolvedValueOnce(result)

    await expect(store.testNetwork()).resolves.toEqual(expected)

    expect(mockDiagnose).toHaveBeenCalledTimes(1)
  })

  it('状态缺失时兜底显示默认状态码，不被空值吞掉', async () => {
    mockDiagnose.mockResolvedValueOnce({ kind: 'throttled' })
    const throttled = await store.testNetwork()
    expect(throttled.login.message).toContain('HTTP 429')

    mockDiagnose.mockResolvedValueOnce({ kind: 'route-missing' })
    const missing = await store.testNetwork()
    expect(missing.login.message).toContain('HTTP 404')

    mockDiagnose.mockResolvedValueOnce({ kind: 'server-error' })
    const failed = await store.testNetwork()
    expect(failed.connection.message).toContain('HTTP 500')
    expect(failed.login.message).toContain('HTTP 500')

    expect(mockDiagnose).toHaveBeenCalledTimes(3)
  })

  it('diagnose 抛错时原样向上传播', async () => {
    const failure = new Error('诊断失败')
    mockDiagnose.mockRejectedValueOnce(failure)

    await expect(store.testNetwork()).rejects.toBe(failure)
    expect(mockDiagnose).toHaveBeenCalledTimes(1)
  })
})

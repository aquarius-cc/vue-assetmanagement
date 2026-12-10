import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGet = vi.hoisted(() => vi.fn())

vi.mock('@/api/request', () => ({ get: mockGet }))

import { networkAPI } from '@/api/network'

const SILENT_OPTIONS = { silentErrors: [405, 429], silentNetworkErrors: true }

function httpError(status: number): Error & { response: { status: number } } {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status },
  })
}

describe('networkAPI.diagnose', () => {
  beforeEach(() => {
    mockGet.mockReset()
  })

  it('2xx 返回 ok，且只探测一次登录端点并携带静默标志', async () => {
    mockGet.mockResolvedValueOnce({ code: 0, data: {}, message: '' })

    await expect(networkAPI.diagnose()).resolves.toEqual({ kind: 'ok' })

    expect(mockGet).toHaveBeenCalledTimes(1)
    expect(mockGet).toHaveBeenCalledWith('/auth/login/', undefined, SILENT_OPTIONS)
  })

  it('405 表示端点存在，映射为 ok', async () => {
    mockGet.mockRejectedValueOnce(httpError(405))

    await expect(networkAPI.diagnose()).resolves.toEqual({ status: 405, kind: 'ok' })
    expect(mockGet).toHaveBeenCalledWith('/auth/login/', undefined, SILENT_OPTIONS)
  })

  it('429 表示限流命中，映射为 throttled', async () => {
    mockGet.mockRejectedValueOnce(httpError(429))

    await expect(networkAPI.diagnose()).resolves.toEqual({ status: 429, kind: 'throttled' })
  })

  it('404 表示路由未匹配，映射为 route-missing', async () => {
    mockGet.mockRejectedValueOnce(httpError(404))

    await expect(networkAPI.diagnose()).resolves.toEqual({ status: 404, kind: 'route-missing' })
  })

  it.each([500, 503, 418])('HTTP %i 映射为 server-error', async (status) => {
    mockGet.mockRejectedValueOnce(httpError(status))

    await expect(networkAPI.diagnose()).resolves.toEqual({ status, kind: 'server-error' })
  })

  it('无状态码的网络层失败映射为 unreachable', async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { request: {} }))

    await expect(networkAPI.diagnose()).resolves.toEqual({ kind: 'unreachable' })
  })

  it('response.status 非数字时按 unreachable 处理', async () => {
    mockGet.mockRejectedValueOnce(
      Object.assign(new Error('malformed response'), { response: { status: '405' } }),
    )

    await expect(networkAPI.diagnose()).resolves.toEqual({ kind: 'unreachable' })
  })
})

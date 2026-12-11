import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  refreshAccessToken,
  cleanupTokenRefreshBroadcastChannel,
  RefreshSessionError,
  MissingRefreshTokenError,
} from '../tokenRefresh'

const axiosPost = vi.hoisted(() => vi.fn())
const tokenObfuscator = vi.hoisted(() => ({
  encodeToken: vi.fn(),
  decodeToken: vi.fn(),
}))
const csrf = vi.hoisted(() => ({ getCsrfToken: vi.fn() }))

vi.mock('axios', () => ({
  default: { post: axiosPost },
  isAxiosError: (e: unknown) => (e as { isAxiosError?: boolean })?.isAxiosError === true,
}))

vi.mock('@/utils/tokenObfuscator', () => tokenObfuscator)
vi.mock('@/utils/csrf', () => csrf)
vi.mock('@/utils/traceId', () => ({ generateTraceId: vi.fn(() => 'test-trace-id') }))

function okResponse(access: string, refresh?: string) {
  return { data: { code: 0, message: 'ok', data: { access, refresh } } }
}

function makeTransientError() {
  const error = new Error('Network Error') as Error & {
    isAxiosError: boolean
    response?: unknown
  }
  error.isAxiosError = true
  return error
}

function makeHttpError(status: number) {
  const error = new Error(`Request failed with status code ${status}`) as Error & {
    isAxiosError: boolean
    response: { status: number; data: Record<string, unknown> }
  }
  error.isAxiosError = true
  error.response = { status, data: {} }
  return error
}

class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = []
  listeners: Array<(event: MessageEvent) => void> = []
  postMessage = vi.fn()
  close = vi.fn()
  name: string

  constructor(name: string) {
    this.name = name
    MockBroadcastChannel.instances.push(this)
  }

  addEventListener(_type: string, fn: (event: MessageEvent) => void) {
    this.listeners.push(fn)
  }

  removeEventListener(_type: string, fn: (event: MessageEvent) => void) {
    this.listeners = this.listeners.filter((l) => l !== fn)
  }
}

describe('refreshAccessToken - no BroadcastChannel support', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('BroadcastChannel', undefined)
    tokenObfuscator.decodeToken.mockReturnValue('refresh-token')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('should refresh successfully without a BroadcastChannel available', async () => {
    axiosPost.mockResolvedValueOnce(okResponse('no-bc-access'))

    const access = await refreshAccessToken('bearer')

    expect(access).toBe('no-bc-access')
  })
})

describe('refreshAccessToken - BroadcastChannel sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    MockBroadcastChannel.instances.length = 0
    cleanupTokenRefreshBroadcastChannel() // 复位模块级单例，保证每个用例从新通道开始
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel)
    tokenObfuscator.decodeToken.mockReturnValue('refresh-token')
    csrf.getCsrfToken.mockReturnValue('csrf-token')
  })

  afterEach(() => {
    cleanupTokenRefreshBroadcastChannel()
    vi.unstubAllGlobals()
  })

  it('should broadcast new tokens and handle incoming access messages', async () => {
    axiosPost.mockResolvedValueOnce(okResponse('bc-access', 'bc-refresh'))

    const access = await refreshAccessToken('bearer')

    expect(access).toBe('bc-access')
    expect(MockBroadcastChannel.instances).toHaveLength(1)
    const channel = MockBroadcastChannel.instances[0]
    expect(channel.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'access',
        channel: 'bearer',
        access: 'bc-access',
        refresh: 'refresh-token',
      }),
    )

    channel.postMessage.mockClear()
    tokenObfuscator.encodeToken.mockClear()
    axiosPost.mockResolvedValueOnce(okResponse('c-access'))

    await refreshAccessToken('cookie')

    expect(channel.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'access', channel: 'cookie', access: 'c-access' }),
    )

    const dispatch = (data: unknown) => {
      for (const fn of channel.listeners) fn({ data } as MessageEvent)
    }
    dispatch(null)
    dispatch({ type: 'other' })
    dispatch({ type: 'access', access: '' })
    dispatch({ type: 'access', access: 'mem-cookie', channel: 'cookie' })
    dispatch({ type: 'access', access: 'mem-bearer', channel: 'bearer' })
    dispatch({ type: 'access', access: 'mem-bearer2', channel: 'bearer', refresh: 'r2' })

    expect(tokenObfuscator.encodeToken).toHaveBeenCalledWith('access_token', 'mem-bearer2')
    expect(tokenObfuscator.encodeToken).toHaveBeenCalledWith('refresh_token', 'r2')
    expect(tokenObfuscator.encodeToken).not.toHaveBeenCalledWith('refresh_token', 'mem-bearer')
  })

  it('[M-HYG-01] cleanup 关闭广播通道；后续 refresh 按需重建', async () => {
    axiosPost.mockResolvedValueOnce(okResponse('pre-cleanup'))
    await refreshAccessToken('bearer')
    expect(MockBroadcastChannel.instances).toHaveLength(1)
    const channel = MockBroadcastChannel.instances[0]
    const listenerCountBefore = channel.listeners.length
    expect(listenerCountBefore).toBeGreaterThan(0)

    cleanupTokenRefreshBroadcastChannel()
    expect(channel.close).toHaveBeenCalled()
    expect(channel.listeners).toHaveLength(0)

    // 重建：cleanup 后下一次刷新按需 new BroadcastChannel
    axiosPost.mockResolvedValueOnce(okResponse('post-cleanup'))
    await refreshAccessToken('bearer')
    expect(MockBroadcastChannel.instances).toHaveLength(2)
    expect(MockBroadcastChannel.instances[1].listeners.length).toBeGreaterThan(0)
  })

  it('[M-HYG-01] cleanup 不影响在途单飞刷新（refreshPromise 不被清理）', async () => {
    axiosPost.mockResolvedValue(okResponse('in-flight'))
    const p1 = refreshAccessToken('bearer')
    const p2 = refreshAccessToken('bearer')
    cleanupTokenRefreshBroadcastChannel()
    const [a, b] = await Promise.all([p1, p2])
    expect(a).toBe('in-flight')
    expect(b).toBe('in-flight')
    expect(axiosPost).toHaveBeenCalledTimes(1)
  })
})

describe('refreshAccessToken - bearer channel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tokenObfuscator.decodeToken.mockReturnValue('refresh-token')
  })

  it('should persist new access AND new refresh token on success', async () => {
    axiosPost.mockResolvedValueOnce(okResponse('new-access', 'new-refresh'))

    const access = await refreshAccessToken('bearer')

    expect(access).toBe('new-access')
    expect(tokenObfuscator.encodeToken).toHaveBeenCalledWith('access_token', 'new-access')
    // 轮换修复：必须持久化新 refresh，否则下次刷新 400
    expect(tokenObfuscator.encodeToken).toHaveBeenCalledWith('refresh_token', 'new-refresh')
  })

  it('should tolerate missing new refresh in response', async () => {
    axiosPost.mockResolvedValueOnce(okResponse('new-access'))

    await refreshAccessToken('bearer')

    expect(tokenObfuscator.encodeToken).toHaveBeenCalledWith('access_token', 'new-access')
    expect(tokenObfuscator.encodeToken).not.toHaveBeenCalledWith('refresh_token', expect.anything())
  })

  it('should throw MissingRefreshTokenError when no refresh token', async () => {
    tokenObfuscator.decodeToken.mockReturnValue(null)

    await expect(refreshAccessToken('bearer')).rejects.toBeInstanceOf(MissingRefreshTokenError)
    expect(axiosPost).not.toHaveBeenCalled()
  })

  it('should throw RefreshSessionError when business code != 0', async () => {
    axiosPost.mockResolvedValueOnce({
      data: { code: 401, message: 'Token 已过期', data: null },
    })

    await expect(refreshAccessToken('bearer')).rejects.toBeInstanceOf(RefreshSessionError)
  })

  it('should throw RefreshSessionError when access missing', async () => {
    axiosPost.mockResolvedValueOnce({ data: { code: 0, message: 'ok', data: {} } })

    await expect(refreshAccessToken('bearer')).rejects.toBeInstanceOf(RefreshSessionError)
  })

  it('should retry once on transient network error then succeed', async () => {
    axiosPost
      .mockRejectedValueOnce(makeTransientError())
      .mockResolvedValueOnce(okResponse('recovered'))

    const access = await refreshAccessToken('bearer')

    expect(access).toBe('recovered')
    expect(axiosPost).toHaveBeenCalledTimes(2)
  })

  // [P1/A-3] 轮换竞态窗口：服务端已完成 refresh 轮换但响应丢失（客户端超时），
  // 旧 refresh 已作废。重试**必须重读存储**拿最新 refresh，而非复用循环外快照——
  // 否则重试携带作废 token 必然 401（本用例锁死「重读」这一行为）
  it('should re-read refresh token from storage on each retry (rotation race)', async () => {
    // 第1次尝试读旧 refresh，重试读新 refresh（模拟轮换后存储已更新）；
    // 其后 broadcastNewToken 的 decodeToken 回落默认值，不影响本断言
    tokenObfuscator.decodeToken
      .mockReturnValueOnce('old-refresh')
      .mockReturnValueOnce('new-refresh')
    axiosPost
      .mockRejectedValueOnce(makeTransientError())
      .mockResolvedValueOnce(okResponse('rotated'))

    const access = await refreshAccessToken('bearer')

    expect(access).toBe('rotated')
    expect(axiosPost).toHaveBeenCalledTimes(2)
    // 第1次携带旧 refresh，重试探查新 refresh（body 为 axios.post 第二参）
    expect(axiosPost.mock.calls[0][1]).toEqual({ refresh: 'old-refresh' })
    expect(axiosPost.mock.calls[1][1]).toEqual({ refresh: 'new-refresh' })
  })

  it('should NOT retry non-transient HTTP 401', async () => {
    axiosPost.mockRejectedValue(makeHttpError(401))

    await expect(refreshAccessToken('bearer')).rejects.toBeDefined()
    expect(axiosPost).toHaveBeenCalledTimes(1)
  })

  it('should single-flight concurrent calls (refresh once)', async () => {
    axiosPost.mockResolvedValue(okResponse('shared-access'))

    const [a, b, c] = await Promise.all([
      refreshAccessToken('bearer'),
      refreshAccessToken('bearer'),
      refreshAccessToken('bearer'),
    ])

    expect(a).toBe('shared-access')
    expect(b).toBe('shared-access')
    expect(c).toBe('shared-access')
    expect(axiosPost).toHaveBeenCalledTimes(1)
  })

  it('should allow a new refresh after the previous one failed', async () => {
    axiosPost
      .mockRejectedValueOnce(makeHttpError(401))
      .mockResolvedValueOnce(okResponse('second-try'))

    await expect(refreshAccessToken('bearer')).rejects.toBeDefined()
    const access = await refreshAccessToken('bearer')
    expect(access).toBe('second-try')
    expect(axiosPost).toHaveBeenCalledTimes(2)
  })

  it('should throw when transient retries are exhausted', async () => {
    axiosPost.mockRejectedValue(makeTransientError())

    await expect(refreshAccessToken('bearer')).rejects.toBeDefined()
    expect(axiosPost).toHaveBeenCalledTimes(2)
  })

  // [BF-225/Step 3][R2] 轮换竞态边界：服务端轮换成功但响应丢失（新 refresh 未落盘），
  // 两轮刷新读到同一旧 refresh → 第 2 轮 400 立即抛出，不无限重试。
  // 真实兜底为 request.ts::handleRefreshFailure 重放（MAX_REFRESH_RETRY_COUNT=2 上限），
  // 本模块内 400 非瞬时错误不触发内部重试（isTransientError 仅网络/429/5xx）。
  it('should NOT infinitely retry when both rounds read the same rotated-away refresh (400)', async () => {
    // 两轮都读到同一旧 refresh（decodeToken 默认返回 'refresh-token'，模拟响应丢失未落盘）
    tokenObfuscator.decodeToken.mockReturnValue('refresh-token')
    axiosPost
      .mockRejectedValueOnce(makeHttpError(400)) // 第 1 轮：旧 refresh 已作废 → 400
      .mockRejectedValueOnce(makeHttpError(400)) // 第 2 轮：仍是同一旧 refresh → 400

    // 第 1 轮立即抛出（400 非瞬时，不触发内部重试）
    await expect(refreshAccessToken('bearer')).rejects.toBeDefined()
    expect(axiosPost).toHaveBeenCalledTimes(1)

    // 第 2 轮（单飞已重置）同样立即抛出，总调用仍为 2（每轮恰 1 次，无无限重试）
    await expect(refreshAccessToken('bearer')).rejects.toBeDefined()
    expect(axiosPost).toHaveBeenCalledTimes(2)
  })
})

describe('refreshAccessToken - cookie channel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    csrf.getCsrfToken.mockReturnValue('csrf-token')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('should send empty body with X-CSRFToken and withCredentials', async () => {
    axiosPost.mockResolvedValueOnce(okResponse('cookie-access'))

    const access = await refreshAccessToken('cookie')

    expect(access).toBe('cookie-access')
    const [, body, config] = axiosPost.mock.calls[0] as [string, unknown, Record<string, unknown>]
    expect(body).toBeUndefined()
    expect(config.headers).toMatchObject({
      'X-CSRFToken': 'csrf-token',
      'X-Requested-With': 'XMLHttpRequest',
    })
    expect(config.withCredentials).toBe(true)
    // cookie 通道不写 localStorage
    expect(tokenObfuscator.encodeToken).not.toHaveBeenCalled()
  })

  it('should skip X-CSRFToken header when csrf token missing', async () => {
    csrf.getCsrfToken.mockReturnValue(null)
    axiosPost.mockResolvedValueOnce(okResponse('cookie-access'))

    await refreshAccessToken('cookie')

    const [, , config] = axiosPost.mock.calls[0] as [string, unknown, Record<string, string>]
    expect(config.headers['X-CSRFToken']).toBeUndefined()
  })

  it('should throw RefreshSessionError on business failure', async () => {
    axiosPost.mockResolvedValueOnce({ data: { code: 401, message: '无效', data: null } })

    await expect(refreshAccessToken('cookie')).rejects.toBeInstanceOf(RefreshSessionError)
  })

  it('should retry once on transient error then succeed', async () => {
    axiosPost
      .mockRejectedValueOnce(makeTransientError())
      .mockResolvedValueOnce(okResponse('cookie-recovered'))

    const access = await refreshAccessToken('cookie')
    expect(access).toBe('cookie-recovered')
    expect(axiosPost).toHaveBeenCalledTimes(2)
  })

  it('should throw when transient retries are exhausted', async () => {
    axiosPost.mockRejectedValue(makeTransientError())

    await expect(refreshAccessToken('cookie')).rejects.toBeDefined()
    expect(axiosPost).toHaveBeenCalledTimes(2)
  })
})

// TECHNICAL_DEBT: >500 lines（存量文件，2026-07-07 基线前已超限；本次修改新增 <50 行，暂不拆分）
import { describe, it, expect, vi, beforeEach } from 'vitest'

type ErrorHandler = (error: unknown) => unknown
type RequestHandler = (config: { method?: string; headers: Record<string, string> }) => {
  headers: Record<string, string>
}

const handlerRef = vi.hoisted(() => ({
  fn: null as ErrorHandler | null,
}))

const requestHandlerRef = vi.hoisted(() => ({
  fn: null as RequestHandler | null,
}))

const mocks = vi.hoisted(() => ({
  instanceGet: vi.fn(),
  instancePost: vi.fn(),
  instancePut: vi.fn(),
  instancePatch: vi.fn(),
  instanceDelete: vi.fn(),
  staticPost: vi.fn(),
}))

const device = vi.hoisted(() => ({
  detectAuthChannel: vi.fn(),
}))

const csrf = vi.hoisted(() => ({
  getCsrfToken: vi.fn(),
}))

vi.mock('axios', () => {
  const mockAxiosInstance = Object.assign(
    vi.fn((config: { method?: string; url?: string; headers?: Record<string, string> }) => {
      const method = config?.method?.toLowerCase()
      if (method === 'get') return mocks.instanceGet(config)
      if (method === 'post') return mocks.instancePost(config)
      if (method === 'put') return mocks.instancePut(config)
      if (method === 'patch') return mocks.instancePatch(config)
      if (method === 'delete') return mocks.instanceDelete(config)
      return Promise.resolve({ data: {} })
    }),
    {
      interceptors: {
        request: {
          use: vi.fn((onFulfilled: unknown) => {
            requestHandlerRef.fn = onFulfilled as RequestHandler
          }),
          eject: vi.fn(),
        },
        response: {
          use: vi.fn((_onFulfilled: unknown, onRejected: unknown) => {
            handlerRef.fn = onRejected as ErrorHandler
          }),
          eject: vi.fn(),
        },
      },
      get: mocks.instanceGet,
      post: mocks.instancePost,
      put: mocks.instancePut,
      patch: mocks.instancePatch,
      delete: mocks.instanceDelete,
    },
  )
  return {
    default: {
      create: vi.fn(() => mockAxiosInstance),
      post: mocks.staticPost,
    },
    isAxiosError: vi.fn(
      (err: unknown) => (err as { isAxiosError?: boolean })?.isAxiosError === true,
    ),
  }
})

vi.mock('element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('@/utils/tokenObfuscator', () => ({
  encodeToken: vi.fn(),
  decodeToken: vi.fn().mockReturnValue(null),
  clearAllAuthTokens: vi.fn(),
}))

vi.mock('@/utils/device', () => device)

vi.mock('@/utils/csrf', () => csrf)

vi.mock('@/utils/traceId', () => ({
  generateTraceId: vi.fn(() => 'test-trace-id'),
}))

import { encodeToken, decodeToken, clearAllAuthTokens } from '@/utils/tokenObfuscator'
import { generateTraceId } from '@/utils/traceId'
import { ElMessage } from 'element-plus'
import {
  unwrapResponse,
  get,
  post,
  put,
  patch,
  del,
  buildLoginRedirectUrl,
  degradedCacheKeys,
  setRedirectToLoginForTest,
  resetSessionLogoutForTest,
} from '@/api/request'
import { MAX_REFRESH_RETRY_COUNT } from '@/api/config'

function getResponseHandler(): ErrorHandler | null {
  return handlerRef.fn
}

function makeAxiosError(
  status: number,
  url = '/test/api',
  data: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const error = new Error(`Request failed with status code ${status}`) as Error & {
    isAxiosError: boolean
    config: {
      url: string
      method?: string
      _retry?: boolean
      _retryCount?: number
      headers: Record<string, string>
    }
    response: { status: number; data: Record<string, unknown>; headers: Record<string, string> }
  }
  error.isAxiosError = true
  error.config = { url, method: 'get', headers: {} }
  error.response = { status, data, headers }
  return error
}

function makeNetworkError(url = '/test/api') {
  const error = new Error('Network Error') as Error & {
    isAxiosError: boolean
    config: {
      url: string
      method?: string
      _retry?: boolean
      _retryCount?: number
      headers: Record<string, string>
    }
    response: undefined
    request: XMLHttpRequest
  }
  error.isAxiosError = true
  error.config = { url, method: 'get', headers: {} }
  error.response = undefined
  error.request = {} as XMLHttpRequest
  return error
}

describe('request', () => {
  beforeEach(() => {
    mocks.instanceGet.mockClear()
    mocks.instancePost.mockClear()
    mocks.instancePut.mockClear()
    mocks.instancePatch.mockClear()
    mocks.instanceDelete.mockClear()
    mocks.staticPost.mockClear()
    vi.mocked(encodeToken).mockClear()
    vi.mocked(decodeToken).mockClear()
    vi.mocked(clearAllAuthTokens).mockClear()
    vi.mocked(ElMessage.error).mockClear()
    vi.mocked(generateTraceId).mockClear()
    vi.mocked(decodeToken).mockReturnValue(null)
    device.detectAuthChannel.mockReturnValue('bearer')
    csrf.getCsrfToken.mockReturnValue(null)
    setRedirectToLoginForTest(vi.fn()) // [M-28] 跳转 stub（避免真实 window.location 跳转）
    resetSessionLogoutForTest() // [M-28] 登出幂等旗跨用例归零
    vi.spyOn(global, 'setTimeout').mockImplementation((fn: () => void) => {
      fn()
      return 0 as unknown as ReturnType<typeof setTimeout>
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('request interceptor', () => {
    it('bearer channel attaches Authorization header', () => {
      device.detectAuthChannel.mockReturnValue('bearer')
      vi.mocked(decodeToken).mockReturnValue('access-tok')

      const config = requestHandlerRef.fn?.({ method: 'get', headers: {} })

      expect(config?.headers.Authorization).toBe('Bearer access-tok')
      expect(config?.headers['X-Requested-With']).toBe('XMLHttpRequest')
    })

    it('cookie channel POST attaches X-CSRFToken, no Authorization', () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      csrf.getCsrfToken.mockReturnValue('csrf-xyz')
      vi.mocked(decodeToken).mockReturnValue('access-tok')

      const config = requestHandlerRef.fn?.({ method: 'post', headers: {} })

      expect(config?.headers['X-CSRFToken']).toBe('csrf-xyz')
      expect(config?.headers.Authorization).toBeUndefined()
    })

    it('cookie channel GET does not attach X-CSRFToken', () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      csrf.getCsrfToken.mockReturnValue('csrf-xyz')

      const config = requestHandlerRef.fn?.({ method: 'get', headers: {} })

      expect(config?.headers['X-CSRFToken']).toBeUndefined()
    })

    it('cookie channel skips X-CSRFToken when csrf cookie missing', () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      csrf.getCsrfToken.mockReturnValue(null)

      const config = requestHandlerRef.fn?.({ method: 'put', headers: {} })

      expect(config?.headers['X-CSRFToken']).toBeUndefined()
    })
  })

  describe('unwrapResponse', () => {
    it('returns data when code is 0', async () => {
      const result = await unwrapResponse(
        Promise.resolve({ code: 0, data: { id: 1 }, message: '' }),
      )
      expect(result).toEqual({ id: 1 })
    })

    it('throws error when code is not 0', async () => {
      await expect(
        unwrapResponse(Promise.resolve({ code: 400, data: null, message: 'Bad Request' })),
      ).rejects.toThrow('Bad Request')
    })

    it('throws default message when code is not 0 and message is empty', async () => {
      await expect(
        unwrapResponse(Promise.resolve({ code: 500, data: null, message: '' })),
      ).rejects.toThrow('请求失败')
    })
  })

  describe('get', () => {
    it('returns response data on success', async () => {
      const responseData = { code: 0, data: { id: 1 }, message: 'ok' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      const result = await get('/test/url')
      expect(result).toEqual(responseData)
      expect(mocks.instanceGet).toHaveBeenCalledWith('/test/url', { params: undefined })
    })

    it('passes params correctly', async () => {
      const responseData = { code: 0, data: {}, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      await get('/test/url', { page: 1, search: 'test' })
      expect(mocks.instanceGet).toHaveBeenCalledWith('/test/url', {
        params: { page: 1, search: 'test' },
      })
    })

    it('filters out null/undefined params', async () => {
      const responseData = { code: 0, data: {}, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      await get('/test/url', { page: 1, search: null, name: undefined, active: true })
      expect(mocks.instanceGet).toHaveBeenCalledWith('/test/url', {
        params: { page: 1, active: true },
      })
    })

    it('passes options object with useCache', async () => {
      const responseData = { code: 0, data: { items: [] }, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      const result = await get('/cached/url', { page: 1 }, { useCache: true, cacheTTL: 60000 })
      expect(result).toEqual(responseData)
    })

    it('supports legacy boolean cache parameter', async () => {
      const responseData = { code: 0, data: {}, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      const result = await get('/legacy/url', undefined, true, 300000)
      expect(result).toEqual(responseData)
      expect(mocks.instanceGet).toHaveBeenCalled()
    })

    it('passes no params when params is undefined', async () => {
      const responseData = { code: 0, data: null, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      await get('/test/url')
      expect(mocks.instanceGet).toHaveBeenCalledWith('/test/url', { params: undefined })
    })

    it('passes silent diagnostic flags into axios config only when provided', async () => {
      const responseData = { code: 0, data: {}, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: responseData })

      await get('/silent/url', undefined, {
        silentErrors: [405, 429],
        silentNetworkErrors: true,
      })

      expect(mocks.instanceGet).toHaveBeenCalledWith('/silent/url', {
        params: undefined,
        silentErrors: [405, 429],
        silentNetworkErrors: true,
      })
    })

    it('[M-29] code===0 成功响应入缓存（第二次调用命中不发请求）', async () => {
      const okData = { code: 0, data: { v: 1 }, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: okData })

      const first = await get('/m29/cache-hit', { page: 1 }, { useCache: true })
      const second = await get('/m29/cache-hit', { page: 1 }, { useCache: true })

      expect(first).toEqual(okData)
      expect(second).toEqual(okData)
      expect(mocks.instanceGet).toHaveBeenCalledTimes(1)
    })

    it('[M-29] code!==0 业务失败体不入缓存（二次调用不命中、真发请求）', async () => {
      const failData = { code: 400, data: null, message: '业务失败' }
      mocks.instanceGet.mockResolvedValueOnce({ data: failData })

      const first = await get('/m29/cache-skip', { page: 1 }, { useCache: true })
      expect(first).toEqual(failData)

      const okData = { code: 0, data: { ok: true }, message: '' }
      mocks.instanceGet.mockResolvedValueOnce({ data: okData })

      const second = await get('/m29/cache-skip', { page: 1 }, { useCache: true })
      expect(second).toEqual(okData)
      expect(mocks.instanceGet).toHaveBeenCalledTimes(2)
    })
  })

  describe('[M-29] buildLoginRedirectUrl 登出回跳 URL 构造', () => {
    it('携带 pathname+search 的 encodeURIComponent 回跳参数', () => {
      expect(buildLoginRedirectUrl({ pathname: '/main/assetdetails', search: '?code=A001' })).toBe(
        '/login?redirect=%2Fmain%2Fassetdetails%3Fcode%3DA001',
      )
    })

    it('根路径与登录页自身保持裸 /login（无回跳价值/防自指）', () => {
      expect(buildLoginRedirectUrl({ pathname: '/', search: '' })).toBe('/login')
      expect(buildLoginRedirectUrl({ pathname: '/login', search: '' })).toBe('/login')
      expect(buildLoginRedirectUrl({ pathname: '/login', search: '?from=1' })).toBe('/login')
    })

    it('search 缺省时仅回跳 pathname', () => {
      expect(buildLoginRedirectUrl({ pathname: '/main' })).toBe('/login?redirect=%2Fmain')
    })

    it('pathname 缺失/非站内路径（location 桩仅含 href）防御回退裸 /login', () => {
      expect(buildLoginRedirectUrl(undefined)).toBe('/login')
      expect(buildLoginRedirectUrl({})).toBe('/login')
      expect(buildLoginRedirectUrl({ pathname: 'https://evil.example/x' })).toBe('/login')
      expect(buildLoginRedirectUrl({ pathname: '//evil.example/x' })).toBe('/login')
    })
  })

  describe('post', () => {
    it('returns response data', async () => {
      const responseData = { code: 0, data: { id: 1 }, message: 'created' }
      mocks.instancePost.mockResolvedValueOnce({ data: responseData })

      const result = await post('/test/url', { name: 'test' })
      expect(result).toEqual(responseData)
      expect(mocks.instancePost).toHaveBeenCalledWith('/test/url', { name: 'test' })
    })

    it('sends without data', async () => {
      const responseData = { code: 0, data: null, message: '' }
      mocks.instancePost.mockResolvedValueOnce({ data: responseData })

      await post('/test/url')
      expect(mocks.instancePost).toHaveBeenCalledWith('/test/url', undefined)
    })
  })

  describe('put', () => {
    it('returns response data', async () => {
      const responseData = { code: 0, data: { id: 1 }, message: 'updated' }
      mocks.instancePut.mockResolvedValueOnce({ data: responseData })

      const result = await put('/test/url/1', { name: 'updated' })
      expect(result).toEqual(responseData)
      expect(mocks.instancePut).toHaveBeenCalledWith('/test/url/1', { name: 'updated' })
    })

    it('sends without data', async () => {
      const responseData = { code: 0, data: null, message: '' }
      mocks.instancePut.mockResolvedValueOnce({ data: responseData })

      await put('/test/url/1')
      expect(mocks.instancePut).toHaveBeenCalledWith('/test/url/1', undefined)
    })
  })

  describe('patch', () => {
    it('returns response data', async () => {
      const responseData = { code: 0, data: { id: 1 }, message: 'patched' }
      mocks.instancePatch.mockResolvedValueOnce({ data: responseData })

      const result = await patch('/test/url/1', { name: 'patched' })
      expect(result).toEqual(responseData)
      expect(mocks.instancePatch).toHaveBeenCalledWith('/test/url/1', { name: 'patched' })
    })

    it('sends without data', async () => {
      const responseData = { code: 0, data: null, message: '' }
      mocks.instancePatch.mockResolvedValueOnce({ data: responseData })

      await patch('/test/url/1')
      expect(mocks.instancePatch).toHaveBeenCalledWith('/test/url/1', undefined)
    })
  })

  describe('del', () => {
    it('returns response data', async () => {
      const responseData = { code: 0, data: null, message: 'deleted' }
      mocks.instanceDelete.mockResolvedValueOnce({ data: responseData })

      const result = await del('/test/url/1')
      expect(result).toEqual(responseData)
      expect(mocks.instanceDelete).toHaveBeenCalledWith('/test/url/1')
    })
  })

  describe('401 token refresh interceptor (bearer channel)', () => {
    it('401 → refresh success → replay with new token', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')
      const newAccessToken = 'new-access-token'
      const originalUrl = '/test/api'

      mocks.staticPost.mockResolvedValueOnce({
        data: {
          code: 0,
          message: 'Token 刷新成功',
          data: { access: newAccessToken, refresh: 'new-refresh-token' },
        },
      })
      mocks.instanceGet.mockResolvedValueOnce({
        data: { code: 0, data: { success: true }, message: 'ok' },
      })

      const error = makeAxiosError(401, originalUrl)
      await getResponseHandler()?.(error)

      expect(mocks.staticPost).toHaveBeenCalledTimes(1)
      expect(encodeToken).toHaveBeenCalledWith('access_token', newAccessToken)
      expect(mocks.instanceGet).toHaveBeenCalled()

      const replayCallArgs = mocks.instanceGet.mock.calls[0][0] as {
        url: string
        headers: { Authorization: string }
      }
      expect(replayCallArgs.url).toBe(originalUrl)
      expect(replayCallArgs.headers.Authorization).toBe(`Bearer ${newAccessToken}`)
    })

    it('401 → refresh business failure → tolerant replay success (rotation race)', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      // 刷新返回业务失败（旧 refresh 已被他处轮换）
      mocks.staticPost.mockResolvedValue({
        data: { code: 401, message: 'Token 已过期', data: null },
      })
      // 宽容重放：原请求用当前 token 重放一次并成功
      mocks.instanceGet.mockResolvedValue({
        data: { code: 0, data: { success: true }, message: 'ok' },
      })

      const error = makeAxiosError(401, '/test/api')
      await getResponseHandler()?.(error)

      expect(mocks.instanceGet).toHaveBeenCalled()
      expect(clearAllAuthTokens).not.toHaveBeenCalled()
      expect(ElMessage.error).not.toHaveBeenCalledWith('登录已过期，请重新登录')
    })

    it('401 → refresh HTTP 401 → tolerant replay rejects without logout (replay not re-intercepted in mock)', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      const refreshError = new Error('Request failed with status code 401') as Error & {
        isAxiosError: boolean
        response: { status: number; data: Record<string, unknown> }
      }
      refreshError.isAxiosError = true
      refreshError.response = { status: 401, data: {} }

      mocks.staticPost.mockRejectedValue(refreshError)
      mocks.instanceGet.mockRejectedValue(makeAxiosError(401, '/test/api'))

      const error = makeAxiosError(401, '/test/api')
      await expect(getResponseHandler()?.(error)).rejects.toBeDefined()

      // 宽容重放已发生，未立即登出（真实 axios 下重放会再进拦截器最终登出）
      expect(mocks.instanceGet).toHaveBeenCalled()
      expect(clearAllAuthTokens).not.toHaveBeenCalled()
    })

    it('refresh network error → transient retry once, keep session', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      mocks.staticPost
        .mockRejectedValueOnce(makeNetworkError('/auth/token/refresh/'))
        .mockResolvedValueOnce({
          data: {
            code: 0,
            message: 'Token 刷新成功',
            data: { access: 'recovered-access', refresh: 'recovered-refresh' },
          },
        })

      mocks.instanceGet.mockResolvedValueOnce({
        data: { code: 0, data: { ok: true }, message: 'ok' },
      })

      const error = makeAxiosError(401, '/test/api')
      await getResponseHandler()?.(error)

      expect(mocks.staticPost).toHaveBeenCalledTimes(2)
      expect(encodeToken).toHaveBeenCalledWith('access_token', 'recovered-access')
      expect(clearAllAuthTokens).not.toHaveBeenCalled()
    })

    it('refresh 429 → transient, no logout', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      const rateLimitError = new Error('Request failed with status code 429') as Error & {
        isAxiosError: boolean
        response: { status: number; data: Record<string, unknown> }
      }
      rateLimitError.isAxiosError = true
      rateLimitError.response = { status: 429, data: { detail: 'Too many requests' } }

      mocks.staticPost.mockRejectedValue(rateLimitError)

      const error = makeAxiosError(401, '/test/api')
      await expect(getResponseHandler()?.(error)).rejects.toBeDefined()

      expect(clearAllAuthTokens).not.toHaveBeenCalled()
      expect(ElMessage.error).toHaveBeenCalledWith('网络异常，请稍后重试')
    })

    it('refresh 5xx → transient, no logout', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      const serverError = new Error('Request failed with status code 500') as Error & {
        isAxiosError: boolean
        response: { status: number; data: Record<string, unknown> }
      }
      serverError.isAxiosError = true
      serverError.response = { status: 500, data: { detail: 'Internal Server Error' } }

      mocks.staticPost.mockRejectedValue(serverError)

      const error = makeAxiosError(401, '/test/api')
      await expect(getResponseHandler()?.(error)).rejects.toBeDefined()

      expect(clearAllAuthTokens).not.toHaveBeenCalled()
      expect(ElMessage.error).toHaveBeenCalledWith('网络异常，请稍后重试')
    })

    it('concurrent two 401s → single flight (refresh called once)', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      mocks.staticPost.mockResolvedValue({
        data: {
          code: 0,
          message: 'Token 刷新成功',
          data: { access: 'shared-access', refresh: 'shared-refresh' },
        },
      })

      mocks.instanceGet.mockResolvedValue({
        data: { code: 0, data: { ok: true }, message: 'ok' },
      })

      const error1 = makeAxiosError(401, '/api/a')
      const error2 = makeAxiosError(401, '/api/b')

      const handler = getResponseHandler()
      await Promise.all([handler?.(error1), handler?.(error2)])

      expect(mocks.staticPost).toHaveBeenCalledTimes(1)
    })

    it('no refresh_token → fatal logout', async () => {
      vi.mocked(decodeToken).mockReturnValue(null)

      const error = makeAxiosError(401, '/test/api')
      await expect(getResponseHandler()?.(error)).rejects.toBeDefined()

      expect(mocks.staticPost).not.toHaveBeenCalled()
      expect(clearAllAuthTokens).toHaveBeenCalled()
      expect(ElMessage.error).toHaveBeenCalledWith('登录已过期，请重新登录')
    })

    it('replay preserves original X-Request-ID', async () => {
      const existingTraceId = 'existing-trace-id'
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      mocks.staticPost.mockResolvedValueOnce({
        data: {
          code: 0,
          message: 'Token 刷新成功',
          data: { access: 'access-token', refresh: 'refresh-token' },
        },
      })
      mocks.instanceGet.mockResolvedValueOnce({
        data: { code: 0, data: {}, message: 'ok' },
      })

      const error = makeAxiosError(401, '/test/api')
      error.config.headers['X-Request-ID'] = existingTraceId

      await getResponseHandler()?.(error)

      const replayHeaders = (
        mocks.instanceGet.mock.calls[0][0] as { headers: Record<string, string> }
      ).headers
      expect(replayHeaders['X-Request-ID']).toBe(existingTraceId)
    })

    it('retry limit exceeded (3rd 401) → no refresh, direct logout', async () => {
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      const error = makeAxiosError(401, '/test/api')
      error.config._retry = false
      error.config._retryCount = 2

      await expect(getResponseHandler()?.(error)).rejects.toBeDefined()

      expect(mocks.staticPost).not.toHaveBeenCalled()
      expect(clearAllAuthTokens).toHaveBeenCalled()
    })
  })

  describe('[M-28] 401 登出幂等（会话失效三连只触发一次）', () => {
    it('并发 401 + 刷新失败（无 refresh token）→ 三连各仅 1 次', async () => {
      const redirect = vi.fn()
      setRedirectToLoginForTest(redirect)
      vi.mocked(decodeToken).mockReturnValue(null) // refreshBearer → MissingRefreshTokenError

      const handler = getResponseHandler()
      const e1 = makeAxiosError(401, '/api/a')
      const e2 = makeAxiosError(401, '/api/b')
      await Promise.allSettled([handler?.(e1), handler?.(e2)])

      expect(clearAllAuthTokens).toHaveBeenCalledTimes(1)
      expect(ElMessage.error).toHaveBeenCalledTimes(1)
      expect(ElMessage.error).toHaveBeenCalledWith('登录已过期，请重新登录')
      expect(redirect).toHaveBeenCalledTimes(1)
    })

    it('重试上限路径并发 → 三连各仅 1 次', async () => {
      const redirect = vi.fn()
      setRedirectToLoginForTest(redirect)
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      const handler = getResponseHandler()
      const e1 = makeAxiosError(401, '/api/a')
      e1.config._retryCount = MAX_REFRESH_RETRY_COUNT
      const e2 = makeAxiosError(401, '/api/b')
      e2.config._retryCount = MAX_REFRESH_RETRY_COUNT
      await Promise.allSettled([handler?.(e1), handler?.(e2)])

      expect(clearAllAuthTokens).toHaveBeenCalledTimes(1)
      expect(ElMessage.error).toHaveBeenCalledTimes(1)
      expect(redirect).toHaveBeenCalledTimes(1)
    })

    it('瞬时错误（refresh 429）不登出：幂等旗不吞合法路径', async () => {
      const redirect = vi.fn()
      setRedirectToLoginForTest(redirect)
      vi.mocked(decodeToken).mockReturnValue('mock-refresh-token')

      const rateLimitError = new Error('Request failed with status code 429') as Error & {
        isAxiosError: boolean
        response: { status: number; data: Record<string, unknown> }
      }
      rateLimitError.isAxiosError = true
      rateLimitError.response = { status: 429, data: {} }
      mocks.staticPost.mockRejectedValue(rateLimitError)

      await expect(getResponseHandler()?.(makeAxiosError(401, '/test/api'))).rejects.toBeDefined()

      expect(clearAllAuthTokens).not.toHaveBeenCalled()
      expect(redirect).not.toHaveBeenCalled()
    })
  })

  describe('401 token refresh interceptor (cookie channel)', () => {
    it('401 → cookie refresh (empty body + CSRF) → replay without Authorization', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      csrf.getCsrfToken.mockReturnValue('csrf-token')
      vi.mocked(decodeToken).mockReturnValue(null)

      mocks.staticPost.mockResolvedValueOnce({
        data: {
          code: 0,
          message: 'Token 刷新成功',
          data: { access: 'cookie-new-access', refresh: 'cookie-new-refresh' },
        },
      })
      mocks.instanceGet.mockResolvedValueOnce({
        data: { code: 0, data: { ok: true }, message: 'ok' },
      })

      const error = makeAxiosError(401, '/test/api')
      await getResponseHandler()?.(error)

      expect(mocks.staticPost).toHaveBeenCalledTimes(1)
      const [url, body, config] = mocks.staticPost.mock.calls[0] as [
        string,
        unknown,
        { headers: Record<string, string>; withCredentials?: boolean },
      ]
      expect(url).toContain('/auth/token/refresh/')
      expect(body).toBeUndefined()
      expect(config.headers['X-CSRFToken']).toBe('csrf-token')
      expect(config.withCredentials).toBe(true)

      const replayArgs = mocks.instanceGet.mock.calls[0][0] as { headers: Record<string, string> }
      expect(replayArgs.headers.Authorization).toBeUndefined()
      // cookie 通道不写 localStorage
      expect(encodeToken).not.toHaveBeenCalled()
    })

    it('401 → cookie refresh business failure → tolerant replay', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      csrf.getCsrfToken.mockReturnValue('csrf-token')
      vi.mocked(decodeToken).mockReturnValue(null)

      mocks.staticPost.mockResolvedValue({
        data: { code: 401, message: 'Token 无效或已过期', data: null },
      })
      mocks.instanceGet.mockResolvedValue({
        data: { code: 0, data: { ok: true }, message: 'ok' },
      })

      const error = makeAxiosError(401, '/test/api')
      await getResponseHandler()?.(error)

      expect(mocks.instanceGet).toHaveBeenCalled()
      expect(clearAllAuthTokens).not.toHaveBeenCalled()
    })
  })

  describe('M-RC-12 降级信号', () => {
    it('GET 失败且命中缓存 → 置位降级信号，错误 toast 恰 1 次（无第二 toast）', async () => {
      const stale = { code: 0, data: { v: 1 }, message: 'ok' }
      // 嵌套构造（同 responseHandler.spec 既有降级用例范式）：
      // 首次 axios 调用先经内层 get 写入缓存，再抛错 → 外层 catch 走 tryFallbackCache
      mocks.instanceGet
        .mockImplementationOnce(async () => {
          await get('/assets/mrc12/', undefined, { useCache: true, cacheTTL: 30_000 })
          throw new Error('network down')
        })
        .mockResolvedValueOnce({ data: stale })

      const fallback = await get('/assets/mrc12/', undefined, { useCache: true })

      expect(fallback._degraded).toBe(true)
      expect(degradedCacheKeys.has('/assets/mrc12/?')).toBe(true)
      // 非 AxiosError 拦截器不弹、降级返回不弹 → 调用方层 0 次额外 toast
      expect(ElMessage.error).not.toHaveBeenCalled()
    })

    it('同 URL 真实网络响应成功 → 清位', async () => {
      mocks.instanceGet.mockClear()
      degradedCacheKeys.add('/assets/mrc12-clear/?')

      mocks.instanceGet.mockResolvedValueOnce({
        data: { code: 0, data: { v: 2 }, message: 'ok' },
      })
      await get('/assets/mrc12-clear/', undefined, true)

      expect(degradedCacheKeys.has('/assets/mrc12-clear/?')).toBe(false)
    })

    it('失败且无缓存 → 不置位并抛出', async () => {
      mocks.instanceGet.mockClear()
      mocks.instanceGet.mockRejectedValueOnce(makeAxiosError(500, '/assets/mrc12-miss/'))

      await expect(get('/assets/mrc12-miss/', undefined, true)).rejects.toThrow()
      expect(degradedCacheKeys.has('/assets/mrc12-miss/?')).toBe(false)
    })
  })

  describe('[M-12/F-05] 500 固定文案 + trace 短号（真实拦截器链）', () => {
    it('500 不直出后端原文，toast 展示 trace 前 8 位', async () => {
      const error = makeAxiosError(
        500,
        '/api/m12-500/',
        { detail: 'Internal Server Error at gunicorn: db password leaked' },
        { 'x-request-id': 'test-trace-id' },
      )

      await expect(getResponseHandler()?.(error)).rejects.toBe(error)
      expect(ElMessage.error).toHaveBeenCalledWith('服务器内部错误，请稍后重试（追踪号：test-tra）')
      expect(JSON.stringify(vi.mocked(ElMessage.error).mock.calls.at(-1))).not.toContain('gunicorn')
    })

    it('500 无响应头 trace_id → 仅固定文案', async () => {
      const error = makeAxiosError(500, '/api/m12-500b/', { detail: 'boom' })

      await expect(getResponseHandler()?.(error)).rejects.toBe(error)
      expect(ElMessage.error).toHaveBeenCalledWith('服务器内部错误，请稍后重试')
    })
  })
})

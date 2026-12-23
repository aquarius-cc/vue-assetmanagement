import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockRequest, mockUnwrapResponse } = vi.hoisted(() => ({
  mockRequest: {
    get: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    post: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    put: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    patch: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    delete: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
  },
  mockUnwrapResponse: vi.fn(
    async (promise: Promise<{ code: number; data: unknown; message: string }>) => {
      const res = await promise
      if (res.code !== 0) throw new Error(res.message || '请求失败')
      return res.data
    },
  ),
}))

vi.mock('@/api/index', () => ({
  request: mockRequest,
  unwrapResponse: mockUnwrapResponse,
  clearCacheByPattern: vi.fn(),
}))

import { authAPI } from '@/api/auth'

function makeAxiosError(partial: {
  status?: number
  data?: unknown
  config?: Record<string, unknown>
  request?: unknown
}): unknown {
  return {
    isAxiosError: true,
    message: 'request failed',
    config: partial.config ?? {},
    response:
      partial.status === undefined
        ? undefined
        : { status: partial.status, data: partial.data, statusText: '', headers: {} },
    request: partial.request,
  }
}

describe('authAPI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('login', () => {
    it('calls POST /auth/login/ with credentials', async () => {
      mockRequest.post.mockResolvedValueOnce({
        code: 0,
        data: { user: { username: 'admin' } },
        message: '',
      })
      await authAPI.login({ auth_username: 'admin', password: '123' })
      expect(mockRequest.post).toHaveBeenCalledWith('/auth/login/', {
        auth_username: 'admin',
        password: '123',
      })
    })

    it('throws when code is not 0', async () => {
      mockRequest.post.mockResolvedValueOnce({ code: 401, data: null, message: '用户名错误' })
      await expect(authAPI.login({ auth_username: 'admin', password: 'wrong' })).rejects.toThrow(
        '用户名错误',
      )
    })

    it('throws 登录失败 when business response has no message', async () => {
      mockRequest.post.mockResolvedValueOnce({ code: 400, data: null, message: '' })
      await expect(authAPI.login({ auth_username: 'admin', password: 'wrong' })).rejects.toThrow(
        '登录失败',
      )
    })

    it('rejects with backend message from response.data.message', async () => {
      const err = new Error('原始错误') as Error & {
        response?: { data?: { message?: string } }
      }
      err.response = { data: { message: '凭证无效' } }
      mockRequest.post.mockRejectedValueOnce(err)
      await expect(authAPI.login({ auth_username: 'admin', password: 'x' })).rejects.toThrow(
        '凭证无效',
      )
    })

    it('rejects with Error message when no backend message', async () => {
      mockRequest.post.mockRejectedValueOnce(new Error('网络连接失败'))
      await expect(authAPI.login({ auth_username: 'admin', password: 'x' })).rejects.toThrow(
        '网络连接失败',
      )
    })

    it('rejects with generic message when rejection is a string', async () => {
      mockRequest.post.mockRejectedValueOnce('oops-string')
      await expect(authAPI.login({ auth_username: 'admin', password: 'x' })).rejects.toThrow(
        '登录失败，请稍后重试',
      )
    })

    it('rejects with generic message on unknown rejection', async () => {
      mockRequest.post.mockRejectedValueOnce({ weird: true })
      await expect(authAPI.login({ auth_username: 'admin', password: 'x' })).rejects.toThrow(
        '登录失败，请稍后重试',
      )
    })

    // [批次5/1-5] 登录信封字段错误红灯：旧逻辑只读 response.data.message，丢失 data 内字段错误
    it('rejects with field errors from login envelope data', async () => {
      mockRequest.post.mockRejectedValueOnce(
        makeAxiosError({
          status: 400,
          data: {
            code: 400,
            message: '参数验证失败',
            data: { auth_username: ['用户名不能为空'] },
          },
        }),
      )
      await expect(authAPI.login({ auth_username: '', password: 'x' })).rejects.toThrow(
        'auth_username: 用户名不能为空',
      )
    })
  })

  describe('logout', () => {
    it('calls POST /auth/logout/ with refresh token', async () => {
      await authAPI.logout('refresh-token-123')
      expect(mockRequest.post).toHaveBeenCalledWith('/auth/logout/', {
        refresh: 'refresh-token-123',
      })
    })

    it('calls POST /auth/logout/ with empty body when no refresh token', async () => {
      await authAPI.logout()
      expect(mockRequest.post).toHaveBeenCalledWith('/auth/logout/', {})
    })

    it('rethrows Error rejections after logging', async () => {
      mockUnwrapResponse.mockRejectedValueOnce(new Error('logout-failed'))
      await expect(authAPI.logout('refresh-token-123')).rejects.toThrow('logout-failed')
    })

    it('rethrows string rejections', async () => {
      mockUnwrapResponse.mockRejectedValueOnce('err-string')
      await expect(authAPI.logout('refresh-token-123')).rejects.toBe('err-string')
    })
  })

  describe('getCurrentUserProfile', () => {
    it('calls GET /auth/profile/', async () => {
      await authAPI.getCurrentUserProfile()
      expect(mockRequest.get).toHaveBeenCalledWith('/auth/profile/')
    })
  })

  describe('changePassword', () => {
    const payload = { old_password: 'OldPass123', password: 'NewPass456' }
    const silentOptions = { silentErrors: [400], silentNetworkErrors: true }

    it('成功时返回 success 并透传静默选项', async () => {
      mockRequest.put.mockResolvedValueOnce({ code: 0, data: null, message: '密码修改成功' })
      const result = await authAPI.changePassword(payload)
      expect(mockRequest.put).toHaveBeenCalledWith('/auth/profile/', payload, silentOptions)
      expect(result).toEqual({ success: true, message: '密码修改成功', notified: false })
    })

    it('业务 code 非 0 时返回失败', async () => {
      mockRequest.put.mockResolvedValueOnce({ code: 400, data: null, message: '更新失败' })
      const result = await authAPI.changePassword(payload)
      expect(result).toEqual({ success: false, message: '更新失败', notified: false })
    })

    it('400 字段错误解析 data 并标记未提示', async () => {
      mockRequest.put.mockRejectedValueOnce(
        makeAxiosError({
          status: 400,
          data: { code: 400, message: '更新失败', data: { old_password: ['原密码错误'] } },
          config: { silentErrors: [400] },
        }),
      )
      const result = await authAPI.changePassword(payload)
      expect(result).toEqual({ success: false, message: '原密码错误', notified: false })
    })

    it('非静默状态（403）标记已提示', async () => {
      mockRequest.put.mockRejectedValueOnce(
        makeAxiosError({
          status: 403,
          data: { message: '无权限' },
          config: { silentErrors: [400] },
        }),
      )
      const result = await authAPI.changePassword(payload)
      expect(result).toEqual({ success: false, message: '无权限', notified: true })
    })

    it('网络错误命中 silentNetworkErrors 时标记未提示', async () => {
      mockRequest.put.mockRejectedValueOnce(
        makeAxiosError({ config: { silentNetworkErrors: true }, request: {} }),
      )
      const result = await authAPI.changePassword(payload)
      expect(result.success).toBe(false)
      expect(result.notified).toBe(false)
    })

    it('非 Axios 错误标记已提示', async () => {
      mockRequest.put.mockRejectedValueOnce(new Error('会话已过期'))
      const result = await authAPI.changePassword(payload)
      expect(result).toEqual({ success: false, message: '会话已过期', notified: true })
    })
  })
})

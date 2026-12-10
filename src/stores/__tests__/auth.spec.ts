// TECHNICAL_DEBT: >500 lines（存量文件，2026-07-07 基线前已超限；本次修改新增 <50 行，暂不拆分）
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '../auth'
import { permissionsAPI } from '@/api/permissions'

const device = vi.hoisted(() => ({
  detectAuthChannel: vi.fn(),
}))

const tokenMemory = vi.hoisted(() => ({
  setInMemoryAccessToken: vi.fn(),
  clearInMemoryAccessToken: vi.fn(),
  getInMemoryAccessToken: vi.fn(),
}))

const tokenRefresh = vi.hoisted(() => ({
  refreshAccessToken: vi.fn(),
}))

// Mock依赖模块
vi.mock('@/api/auth', () => ({
  authAPI: {
    login: vi.fn(),
    logout: vi.fn(),
    changePassword: vi.fn(),
    getCurrentUserProfile: vi.fn(),
  },
}))

vi.mock('@/api/permissions', () => ({
  permissionsAPI: {
    getMyPermissions: vi.fn(),
  },
}))

vi.mock('@/utils/tokenObfuscator', () => ({
  encodeToken: vi.fn(),
  decodeToken: vi.fn(),
  clearAllAuthTokens: vi.fn(),
  removeToken: vi.fn(),
}))

vi.mock('@/utils/device', () => device)

vi.mock('@/utils/tokenMemory', () => tokenMemory)

vi.mock('@/utils/tokenRefresh', () => tokenRefresh)

vi.mock('element-plus', () => ({
  ElMessage: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

describe('AuthStore', () => {
  let authStore: ReturnType<typeof useAuthStore>

  beforeEach(() => {
    // 创建新的Pinia实例并激活
    const pinia = createPinia()
    setActivePinia(pinia)
    authStore = useAuthStore()

    // 清除所有mock调用记录
    vi.clearAllMocks()

    // 默认 bearer 通道（happy-dom 的 userAgent 非移动端，显式 mock 保证确定性）
    device.detectAuthChannel.mockReturnValue('bearer')

    // 默认权限加载成功（空权限集），各测试可按需覆盖
    vi.mocked(permissionsAPI.getMyPermissions).mockResolvedValue({
      permissions: [],
      data_scope: {
        scope_type: 'departments',
        department_codes: [],
        include_children: false,
      },
    })
  })

  describe('初始化状态', () => {
    it('应该初始化为未登录状态', () => {
      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.authInfo).toBeNull()
      expect(authStore.access_token).toBeNull()
      expect(authStore.refresh_token).toBeNull()
    })

    it('应该初始化RBAC角色为regular_user', () => {
      expect(authStore.userRole).toBe('regular_user')
      expect(authStore.userDepartmentCode).toBeNull()
    })
  })

  describe('静默退出', () => {
    it('应该正确清除所有认证状态', () => {
      // 先设置一些状态
      authStore.authInfo = { auth_id: 1, auth_username: 'test', isactive: true }
      authStore.isLoggedIn = true
      authStore.access_token = 'test-token'

      // 执行静默退出
      authStore.silentLogout()

      // 验证状态已清除
      expect(authStore.authInfo).toBeNull()
      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.access_token).toBeNull()
      expect(authStore.refresh_token).toBeNull()
    })

    it('应该重置RBAC角色和部门编码', () => {
      authStore.userRole = 'admin'
      authStore.userDepartmentCode = 'DEP001'

      authStore.silentLogout()

      expect(authStore.userRole).toBe('regular_user')
      expect(authStore.userDepartmentCode).toBeNull()
    })

    it('应该调用clearAllAuthTokens和localStorage.removeItem', async () => {
      const { clearAllAuthTokens } = vi.mocked(await import('@/utils/tokenObfuscator'))
      const removeItemSpy = vi.spyOn(localStorage, 'removeItem')

      authStore.silentLogout()

      expect(clearAllAuthTokens).toHaveBeenCalled()
      expect(removeItemSpy).toHaveBeenCalledWith('authInfo')
    })
  })

  describe('更新认证信息', () => {
    it('应该正确更新认证信息', () => {
      // 先设置初始认证信息
      authStore.authInfo = { auth_id: 1, auth_username: 'test', isactive: true }

      // 更新部分信息
      authStore.updateAuthInfo({ isactive: false })

      // 验证信息已更新
      expect(authStore.authInfo).toEqual({
        auth_id: 1,
        auth_username: 'test',
        isactive: false,
      })
    })

    it('authInfo为null时不应抛出异常', () => {
      authStore.authInfo = null
      expect(() => authStore.updateAuthInfo({ isactive: false })).not.toThrow()
    })
  })

  describe('logout', () => {
    it('有refresh_token时应调用后端logout API', async () => {
      const { authAPI } = await import('@/api/auth')
      const { clearAllAuthTokens } = vi.mocked(await import('@/utils/tokenObfuscator'))

      authStore.refresh_token = 'refresh-token-123'
      vi.mocked(authAPI.logout).mockResolvedValue(undefined)

      await authStore.logout()

      expect(authAPI.logout).toHaveBeenCalledWith('refresh-token-123')
      expect(clearAllAuthTokens).toHaveBeenCalled()
      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.authInfo).toBeNull()
    })

    it('无refresh_token时应跳过API调用仅清除本地状态', async () => {
      const { authAPI } = await import('@/api/auth')
      const { decodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))

      authStore.refresh_token = null
      vi.mocked(decodeToken).mockReturnValue(null)

      await authStore.logout()

      expect(authAPI.logout).not.toHaveBeenCalled()
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('后端API失败时仍应清除本地状态', async () => {
      const { authAPI } = await import('@/api/auth')

      authStore.refresh_token = 'refresh-token-123'
      authStore.isLoggedIn = true
      vi.mocked(authAPI.logout).mockRejectedValue(new Error('网络异常'))

      await authStore.logout()

      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.authInfo).toBeNull()
      expect(authStore.access_token).toBeNull()
    })

    it('cookie通道即使无token也应调用logout API（后端删除Cookie）', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { authAPI } = await import('@/api/auth')

      authStore.refresh_token = null
      vi.mocked(authAPI.logout).mockResolvedValue(undefined)

      await authStore.logout()

      expect(authAPI.logout).toHaveBeenCalledWith(undefined)
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('退出后应重置RBAC角色和部门编码', async () => {
      authStore.userRole = 'admin'
      authStore.userDepartmentCode = 'DEP001'
      authStore.refresh_token = 'refresh-token-123'

      const { authAPI } = await import('@/api/auth')
      vi.mocked(authAPI.logout).mockResolvedValue(undefined)

      await authStore.logout()

      expect(authStore.userRole).toBe('regular_user')
      expect(authStore.userDepartmentCode).toBeNull()
    })

    it('默认提示退出成功', async () => {
      const { authAPI } = await import('@/api/auth')
      authStore.refresh_token = 'refresh-token-123'
      vi.mocked(authAPI.logout).mockResolvedValue(undefined)

      await authStore.logout()

      expect(ElMessage.success).toHaveBeenCalledWith('退出成功')
    })

    it('silent=true 时不提示成功', async () => {
      const { authAPI } = await import('@/api/auth')
      authStore.refresh_token = 'refresh-token-123'
      vi.mocked(authAPI.logout).mockResolvedValue(undefined)

      await authStore.logout(true)

      expect(ElMessage.success).not.toHaveBeenCalled()
    })

    it('silent=true 且接口异常时不提示警告', async () => {
      const { authAPI } = await import('@/api/auth')
      authStore.refresh_token = 'refresh-token-123'
      vi.mocked(authAPI.logout).mockRejectedValue(new Error('网络异常'))

      await authStore.logout(true)

      expect(ElMessage.warning).not.toHaveBeenCalled()
      expect(authStore.isLoggedIn).toBe(false)
    })
  })

  describe('changePassword', () => {
    it('成功后调用 authAPI 并静默登出', async () => {
      const { authAPI } = await import('@/api/auth')

      authStore.refresh_token = 'refresh-token-123'
      vi.mocked(authAPI.changePassword).mockResolvedValue({
        success: true,
        message: '密码修改成功',
        notified: false,
      })
      vi.mocked(authAPI.logout).mockResolvedValue(undefined)

      const result = await authStore.changePassword({ old_password: 'old', password: 'new' })

      expect(authAPI.changePassword).toHaveBeenCalledWith({ old_password: 'old', password: 'new' })
      expect(authAPI.logout).toHaveBeenCalledWith('refresh-token-123')
      expect(result).toEqual({ success: true, message: '密码修改成功', notified: false })
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('失败时不触发登出并原样返回结果', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.changePassword).mockResolvedValue({
        success: false,
        message: '原密码错误',
        notified: false,
      })

      const result = await authStore.changePassword({ old_password: 'bad', password: 'new' })

      expect(authAPI.logout).not.toHaveBeenCalled()
      expect(result).toEqual({ success: false, message: '原密码错误', notified: false })
    })
  })

  describe('initAuthState', () => {
    it('有保存的认证信息时应恢复登录状态', async () => {
      const { decodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))

      // 构造一个包含role的JWT payload (Base64编码)
      const payload = { role: 'admin', department_code: 'DEP001' }
      const token = `header.${btoa(JSON.stringify(payload))}.signature`

      vi.mocked(decodeToken).mockImplementation((key: string) => {
        const map: Record<string, string> = {
          authInfo: JSON.stringify({ auth_id: 1, auth_username: 'admin', isactive: true }),
          access_token: token,
          refresh_token: 'refresh-token',
        }
        return map[key as string] || null
      })

      const result = await authStore.initAuthState()

      expect(result).toBe(true)
      expect(authStore.isLoggedIn).toBe(true)
      expect(authStore.authInfo).toEqual({ auth_id: 1, auth_username: 'admin', isactive: true })
      expect(authStore.access_token).toBe(token)
      expect(authStore.refresh_token).toBe('refresh-token')
      expect(authStore.userRole).toBe('admin')
      expect(authStore.userDepartmentCode).toBe('DEP001')
    })

    it('无保存的认证信息时应返回false', async () => {
      const { decodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))
      vi.mocked(decodeToken).mockReturnValue(null)

      const result = await authStore.initAuthState()

      expect(result).toBe(false)
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('JSON解析失败时应调用silentLogout', async () => {
      const { decodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))

      vi.mocked(decodeToken).mockImplementation((key: string) => {
        const map: Record<string, string> = {
          authInfo: 'invalid-json{{{',
          access_token: 'token',
          refresh_token: 'refresh',
        }
        return map[key as string] || null
      })

      const result = await authStore.initAuthState()

      expect(result).toBe(false)
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('cookie通道应经refresh验证会话并同步profile RBAC', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { refreshAccessToken } = vi.mocked(await import('@/utils/tokenRefresh'))
      const { authAPI } = await import('@/api/auth')

      vi.mocked(refreshAccessToken).mockResolvedValue('cookie-access-token')
      vi.mocked(authAPI.getCurrentUserProfile).mockResolvedValue({
        auth_id: 1,
        auth_username: 'admin',
        auth_is_active: true,
        role: 'system_admin',
        department_code: 'DEP001',
        is_superuser: true,
      } as any)

      const result = await authStore.initAuthState()

      expect(refreshAccessToken).toHaveBeenCalledWith('cookie')
      expect(authStore.access_token).toBe('cookie-access-token')
      expect(result).toBe(true)
      expect(authStore.isLoggedIn).toBe(true)
      expect(authStore.userRole).toBe('system_admin')
      expect(authStore.userDepartmentCode).toBe('DEP001')
      expect(authStore.isSuperuser).toBe(true)
    })

    it('cookie通道refresh失败时应silentLogout', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { refreshAccessToken } = vi.mocked(await import('@/utils/tokenRefresh'))
      vi.mocked(refreshAccessToken).mockRejectedValue(new Error('会话失效'))

      const result = await authStore.initAuthState()

      expect(result).toBe(false)
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('重复调用应直接返回已初始化状态', async () => {
      const { decodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))
      const token = `header.${btoa(JSON.stringify({ role: 'admin' }))}.signature`
      vi.mocked(decodeToken).mockImplementation((key: string) => {
        const map: Record<string, string> = {
          authInfo: JSON.stringify({ auth_id: 1, auth_username: 'admin', isactive: true }),
          access_token: token,
          refresh_token: 'refresh-token',
        }
        return map[key] || null
      })

      await authStore.initAuthState()
      const callsAfterFirst = decodeToken.mock.calls.length

      expect(await authStore.initAuthState()).toBe(true)
      expect(decodeToken.mock.calls.length).toBe(callsAfterFirst)
    })

    // ===== [P1/A-2] 瞬时故障分级（拍板4·A1：保留会话 + 不置 authInitialized + 重抛） =====

    /** 构造无 response 的 AxiosError（isTransientError 判定为瞬时的标准形态） */
    function makeTransientAxiosError(): Error & { isAxiosError: boolean; code: string } {
      const err = new Error('Network Error') as Error & {
        isAxiosError: boolean
        code: string
      }
      err.isAxiosError = true
      err.code = 'ERR_NETWORK'
      return err
    }

    it('cookie通道瞬时故障应保留会话、不置authInitialized并重抛原错误', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { refreshAccessToken } = vi.mocked(await import('@/utils/tokenRefresh'))
      const transientErr = makeTransientAxiosError()
      vi.mocked(refreshAccessToken).mockRejectedValueOnce(transientErr)

      await expect(authStore.initAuthState()).rejects.toBe(transientErr) // 原对象引用重抛

      // 瞬时：会话保留（未登出）、authInitialized 不置位（下次导航/横幅重试可重验）、
      // 横幅状态置位（App.vue 消费）、pendingRetryRoute 由 guard 侧存（store 拿不到 to）
      expect(authStore.authInitialized).toBe(false)
      expect(authStore.isLoggedIn).toBe(false) // verifyCookieSession 未走到 getAuthInfo，本就未登录
      // 横幅位由 initAuthState 瞬时分支置位（App.vue 消费）；pendingRetryRoute 由
      // guard 侧存 to.fullPath（store 拿不到 to），initAuthState 重抛路径保持 null
      expect(authStore.authInitTransient).toBe(true)
      expect(authStore.pendingRetryRoute).toBeNull()
    })

    it('瞬时故障后重试成功应置authInitialized并清横幅位（自愈）', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { refreshAccessToken } = vi.mocked(await import('@/utils/tokenRefresh'))
      const { authAPI } = await import('@/api/auth')

      vi.mocked(refreshAccessToken).mockRejectedValueOnce(makeTransientAxiosError())
      await expect(authStore.initAuthState()).rejects.toThrow()
      expect(authStore.authInitTransient).toBe(true)

      // 横幅重试：网络恢复 → 成功路径
      vi.mocked(refreshAccessToken).mockResolvedValueOnce('cookie-access-token')
      vi.mocked(authAPI.getCurrentUserProfile).mockResolvedValue({
        auth_id: 1,
        auth_username: 'admin',
        auth_is_active: true,
      } as any)

      const result = await authStore.initAuthState()

      expect(result).toBe(true)
      expect(authStore.authInitialized).toBe(true)
      expect(authStore.authInitTransient).toBe(false) // 横幅消隐
      expect(authStore.isLoggedIn).toBe(true)
    })

    it('cookie通道终态失败应登出并置authInitialized（守卫不再重复初始化）', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { refreshAccessToken } = vi.mocked(await import('@/utils/tokenRefresh'))
      // 401 响应 = 终态（非瞬时）
      const terminalErr = Object.assign(new Error('Unauthorized'), {
        isAxiosError: true,
        code: 'ERR_BAD_REQUEST',
        response: { status: 401, data: {} },
      })
      vi.mocked(refreshAccessToken).mockRejectedValueOnce(terminalErr)

      const result = await authStore.initAuthState()

      expect(result).toBe(false)
      expect(authStore.authInitialized).toBe(true) // 终态置位，守卫不重复初始化
      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.authInitTransient).toBe(false)
    })

    it('getAuthInfo瞬时故障应保留会话（不登出）且复用原error对象引用', async () => {
      const { authAPI } = await import('@/api/auth')
      const transientErr = makeTransientAxiosError()
      vi.mocked(authAPI.getCurrentUserProfile).mockRejectedValueOnce(transientErr)

      await expect(authStore.getAuthInfo()).rejects.toBe(transientErr) // 不 new Error，同引用

      expect(authStore.isLoggedIn).toBe(false) // 本就未登录（无登出动作发生）
      // 红线2：message 变异为约定文案（供上层/guards 消费），对象身份不变
      expect((transientErr as Error).message).toBe('获取用户信息失败')
    })

    it('handleAuthFailure同一error引用二次判定应幂等（WeakSet去重，不二次登出）', async () => {
      const { authAPI } = await import('@/api/auth')
      const terminalErr = Object.assign(new Error('Unauthorized'), {
        isAxiosError: true,
        code: 'ERR_BAD_REQUEST',
        response: { status: 401, data: {} },
      })
      vi.mocked(authAPI.getCurrentUserProfile).mockRejectedValueOnce(terminalErr)

      await expect(authStore.getAuthInfo()).rejects.toThrow()
      expect(authStore.isLoggedIn).toBe(false) // 第一次判定已登出

      // 同一引用第二次进入（模拟 getAuthInfo→guard 冒泡链）：WeakSet 短路，
      // 返回同一判定（终态 false），不重复登出/日志（红线1：登出唯一出口且恰一次）
      expect(authStore.handleAuthFailure(terminalErr, '二次判定')).toBe(false)
      expect(authStore.handleAuthFailure(terminalErr, '三次判定')).toBe(false)
    })

    it('handleAuthFailure瞬时错误应返回true且保留会话', async () => {
      const transientErr = makeTransientAxiosError()
      expect(authStore.handleAuthFailure(transientErr, '瞬时判定')).toBe(true)
      expect(authStore.authInitTransient).toBe(false) // handleAuthFailure 本身不置横幅位（initAuthState/guard 侧置）
      // 同一引用二次进入幂等
      expect(authStore.handleAuthFailure(transientErr, '瞬时二次')).toBe(true)
    })

    it('silentLogout应清空authInitTransient与pendingRetryRoute（同生同灭）', async () => {
      authStore.authInitTransient = true
      authStore.pendingRetryRoute = '/main/assetdetails/RC-1'

      authStore.silentLogout()

      expect(authStore.authInitTransient).toBe(false)
      expect(authStore.pendingRetryRoute).toBeNull()
    })
  })

  describe('getAuthInfo', () => {
    it('成功获取用户信息时应更新authInfo', async () => {
      const { authAPI } = await import('@/api/auth')
      const { encodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))

      vi.mocked(authAPI.getCurrentUserProfile).mockResolvedValue({
        auth_id: 1,
        auth_username: 'testuser',
        auth_is_active: true,
      } as any)

      await authStore.getAuthInfo()

      expect(authStore.authInfo).toEqual({
        auth_id: 1,
        auth_username: 'testuser',
        isactive: true,
      })
      expect(encodeToken).toHaveBeenCalledWith(
        'authInfo',
        JSON.stringify({ auth_id: 1, auth_username: 'testuser', isactive: true }),
      )
    })

    it('profile返回RBAC字段时应同步角色与isSuperuser', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.getCurrentUserProfile).mockResolvedValue({
        auth_id: 1,
        auth_username: 'admin',
        auth_is_active: true,
        role: 'system_admin',
        department_code: 'DEP001',
        is_superuser: true,
      } as any)

      await authStore.getAuthInfo()

      expect(authStore.userRole).toBe('system_admin')
      expect(authStore.userDepartmentCode).toBe('DEP001')
      expect(authStore.isSuperuser).toBe(true)
      expect(authStore.isLoggedIn).toBe(true)
    })

    it('API失败时应调用silentLogout并抛出异常', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.getCurrentUserProfile).mockRejectedValue(new Error('获取失败'))

      await expect(authStore.getAuthInfo()).rejects.toThrow('获取用户信息失败')
      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.authInfo).toBeNull()
    })
  })

  describe('login', () => {
    it('登录成功时应更新所有认证状态', async () => {
      const { authAPI } = await import('@/api/auth')
      const { encodeToken: _encodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))

      // 构造JWT payload
      const jwtPayload = { role: 'system_admin', department_code: 'DEP001' }
      const accessToken = `header.${btoa(JSON.stringify(jwtPayload))}.signature`
      const refreshToken = 'refresh-token-123'

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 0,
        message: 'success',
        data: {
          user: { auth_id: 1, auth_username: 'admin', auth_is_active: true },
          access: accessToken,
          refresh: refreshToken,
        },
      } as any)

      const result = await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(result.success).toBe(true)
      expect(authStore.isLoggedIn).toBe(true)
      expect(authStore.access_token).toBe(accessToken)
      expect(authStore.refresh_token).toBe(refreshToken)
      expect(authStore.authInfo).toEqual({
        auth_id: 1,
        auth_username: 'admin',
        isactive: true,
      })
      expect(authStore.userRole).toBe('system_admin')
      expect(authStore.userDepartmentCode).toBe('DEP001')
    })

    it('登录成功时应持久化存储认证信息', async () => {
      const { authAPI } = await import('@/api/auth')
      const { encodeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 0,
        message: 'success',
        data: {
          user: { auth_id: 1, auth_username: 'admin', auth_is_active: true },
          access: 'access-token',
          refresh: 'refresh-token',
        },
      } as any)

      await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(encodeToken).toHaveBeenCalledWith('access_token', 'access-token')
      expect(encodeToken).toHaveBeenCalledWith('refresh_token', 'refresh-token')
      expect(encodeToken).toHaveBeenCalledWith(
        'authInfo',
        JSON.stringify({ auth_id: 1, auth_username: 'admin', isactive: true }),
      )
    })

    it('登录失败时应返回错误信息且不更新状态', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 1,
        message: '用户名或密码错误',
        data: null,
      } as any)

      const result = await authStore.login({ auth_username: 'wrong', password: 'wrong' })

      expect(result.success).toBe(false)
      expect(result.message).toBe('用户名或密码错误')
      expect(authStore.isLoggedIn).toBe(false)
      expect(authStore.authInfo).toBeNull()
    })

    it('登录失败时应返回默认错误信息', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 1,
        message: null,
        data: null,
      } as any)

      const result = await authStore.login({ auth_username: 'wrong', password: 'wrong' })

      expect(result.success).toBe(false)
      expect(result.message).toBe('登录失败')
    })

    it('API异常时应捕获Error并返回错误信息', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.login).mockRejectedValue(new Error('网络连接超时'))

      const result = await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(result.success).toBe(false)
      expect(result.message).toBe('网络连接超时')
      expect(authStore.isLoggedIn).toBe(false)
    })

    it('API异常时应返回默认错误信息', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.login).mockRejectedValue('unknown error')

      const result = await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(result.success).toBe(false)
      expect(result.message).toBe('登录失败，请检查用户名和密码或后端服务器状态')
    })

    it('Error无message时应返回默认错误信息', async () => {
      const { authAPI } = await import('@/api/auth')
      vi.mocked(authAPI.login).mockRejectedValue(new Error(''))

      const result = await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(result.message).toBe('登录失败，请检查用户名和密码或后端服务器状态')
    })

    it('[B-36] AxiosError 应取后端 message（而非 axios 英文 message）', async () => {
      const { authAPI } = await import('@/api/auth')

      // 真实形态：AxiosError 继承 Error，且带 isAxiosError 标记与 response.data
      vi.mocked(authAPI.login).mockRejectedValue(
        Object.assign(new Error('Request failed with status code 401'), {
          isAxiosError: true,
          response: { status: 401, data: { message: '用户名或密码错误' } },
        }),
      )
      expect((await authStore.login({ auth_username: 'admin', password: '123456' })).message).toBe(
        '用户名或密码错误',
      )

      // 后端未给 message → 回落默认文案（不暴露 axios 英文 message）
      vi.mocked(authAPI.login).mockRejectedValue(
        Object.assign(new Error('Request failed with status code 500'), {
          isAxiosError: true,
          response: { status: 500, data: {} },
        }),
      )
      expect((await authStore.login({ auth_username: 'admin', password: '123456' })).message).toBe(
        '登录失败，请检查用户名和密码或后端服务器状态',
      )
    })

    it('[B-36] 非 AxiosError 的普通对象回落默认文案', async () => {
      const { authAPI } = await import('@/api/auth')
      vi.mocked(authAPI.login).mockRejectedValue({ response: { data: { message: '后端拒绝' } } })
      expect((await authStore.login({ auth_username: 'admin', password: '123456' })).message).toBe(
        '登录失败，请检查用户名和密码或后端服务器状态',
      )
    })

    it('JWT无role字段时应使用默认角色regular_user', async () => {
      const { authAPI } = await import('@/api/auth')

      const accessToken = `header.${btoa(JSON.stringify({}))}.signature`

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 0,
        message: 'success',
        data: {
          user: { auth_id: 1, auth_username: 'admin', auth_is_active: true },
          access: accessToken,
          refresh: 'refresh-token',
        },
      } as any)

      await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(authStore.userRole).toBe('regular_user')
      expect(authStore.userDepartmentCode).toBeNull()
    })

    it('JWT解析失败时应使用默认角色', async () => {
      const { authAPI } = await import('@/api/auth')

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 0,
        message: 'success',
        data: {
          user: { auth_id: 1, auth_username: 'admin', auth_is_active: true },
          access: 'invalid-jwt-token',
          refresh: 'refresh-token',
        },
      } as any)

      await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(authStore.userRole).toBe('regular_user')
      expect(authStore.userDepartmentCode).toBeNull()
    })

    it('cookie通道登录不应持久化token，仅存内存并清除历史bearer token', async () => {
      device.detectAuthChannel.mockReturnValue('cookie')
      const { authAPI } = await import('@/api/auth')
      const { encodeToken, removeToken } = vi.mocked(await import('@/utils/tokenObfuscator'))
      const { setInMemoryAccessToken } = vi.mocked(await import('@/utils/tokenMemory'))

      vi.mocked(authAPI.login).mockResolvedValue({
        code: 0,
        message: 'success',
        data: {
          user: { auth_id: 1, auth_username: 'admin', auth_is_active: true },
          access: 'cookie-access',
          refresh: 'cookie-refresh',
        },
      } as any)

      const result = await authStore.login({ auth_username: 'admin', password: '123456' })

      expect(result.success).toBe(true)
      expect(authStore.refresh_token).toBeNull()
      expect(authStore.access_token).toBe('cookie-access')
      expect(setInMemoryAccessToken).toHaveBeenCalledWith('cookie-access')
      expect(removeToken).toHaveBeenCalledWith('access_token')
      expect(removeToken).toHaveBeenCalledWith('refresh_token')
      expect(encodeToken).not.toHaveBeenCalledWith('access_token', 'cookie-access')
      expect(encodeToken).not.toHaveBeenCalledWith('refresh_token', 'cookie-refresh')
      // 非敏感 authInfo 仍持久化
      expect(encodeToken).toHaveBeenCalledWith(
        'authInfo',
        JSON.stringify({ auth_id: 1, auth_username: 'admin', isactive: true }),
      )
    })
  })
})

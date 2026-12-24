// TECHNICAL_DEBT: >500 lines（存量文件，2026-07-07 基线前已超限；本次修改新增 <50 行，暂不拆分）
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { decodeToken } from '@/utils/tokenObfuscator'
import { ElMessage } from 'element-plus'
import { setupAuthGuard } from '../guards'
import { routesMainSystem } from '../routes-main-system'

vi.mock('@/utils/tokenObfuscator', () => ({
  decodeToken: vi.fn(),
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
  },
}))

const mockInitAuthState = vi.fn()
const mockSilentLogout = vi.fn()
const mockGetAuthInfo = vi.fn().mockResolvedValue(undefined)
const mockLoadMyPermissions = vi.fn().mockResolvedValue(undefined)
const mockInitAppState = vi.fn()
const mockSetLoading = vi.fn()
const mockSetPageTitle = vi.fn()
const mockSetBreadcrumbs = vi.fn()
// [P1/A-2] 登出唯一出口迁移到 auth store 的 handleAuthFailure：guards 不再自行
// silentLogout。mock 默认返回 false（终态）；瞬时用例单独 mockResolvedValue(true)
// （契约变化：原「guards 调 silentLogout」断言改为「handleAuthFailure 被调且次数精确」）
const mockHandleAuthFailure = vi.fn().mockReturnValue(false)

const mockAuthStore = {
  authInfo: null as any,
  isLoggedIn: false,
  access_token: null as string | null,
  userRole: 'regular_user',
  isSuperuser: false,
  authInitialized: true,
  permissions: [] as string[],
  permissionsLoaded: false, // N1: 权限加载完成标记
  // [P1/A-2] 瞬时故障横幅状态（guard 瞬时分支写入 to.fullPath / true）
  authInitTransient: false,
  pendingRetryRoute: null as string | null,
  initAuthState: mockInitAuthState,
  silentLogout: mockSilentLogout,
  handleAuthFailure: mockHandleAuthFailure,
  getAuthInfo: mockGetAuthInfo,
  loadMyPermissions: mockLoadMyPermissions,
}

const mockAppStore = {
  setLoading: mockSetLoading,
  setPageTitle: mockSetPageTitle,
  setBreadcrumbs: mockSetBreadcrumbs,
  initAppState: mockInitAppState,
}

vi.mock('@/stores/auth', () => ({
  useAuthStore: vi.fn(() => mockAuthStore),
}))

vi.mock('@/stores/app', () => ({
  useAppStore: vi.fn(() => mockAppStore),
}))

const mockSessionStore = { pendingRestore: false, clear: vi.fn() }

vi.mock('@/stores/groupedAssetSession', () => ({
  useGroupedAssetSession: vi.fn(() => mockSessionStore),
}))

// [M-29] 过期续期依赖：refreshAccessToken 单飞刷新与 detectAuthChannel 通道识别
const mockRefreshAccessToken = vi.fn()

vi.mock('@/utils/tokenRefresh', () => ({
  refreshAccessToken: (...args: unknown[]) => mockRefreshAccessToken(...args),
}))

vi.mock('@/utils/device', () => ({
  detectAuthChannel: vi.fn(() => 'cookie'),
}))

describe('Router Guards', () => {
  let mockRouter: any
  let beforeEachCallback: any
  let afterEachCallback: any

  // 构造模拟 JWT token（header.payload.signature 格式）

  beforeEach(() => {
    vi.clearAllMocks()
    mockRefreshAccessToken.mockReset()
    mockAuthStore.authInfo = null
    mockAuthStore.isLoggedIn = false
    mockAuthStore.access_token = null
    mockAuthStore.userRole = 'regular_user'
    mockAuthStore.isSuperuser = false
    mockAuthStore.authInitialized = true
    mockAuthStore.permissions = []
    mockAuthStore.permissionsLoaded = false
    mockAuthStore.authInitTransient = false
    mockAuthStore.pendingRetryRoute = null
    mockHandleAuthFailure.mockReturnValue(false)
    mockSessionStore.pendingRestore = false

    mockRouter = {
      beforeEach: vi.fn((cb: any) => {
        beforeEachCallback = cb
      }),
      afterEach: vi.fn((cb: any) => {
        afterEachCallback = cb
      }),
    }
  })

  function setupAndCapture() {
    setupAuthGuard(mockRouter)
  }

  describe('beforeEach guard', () => {
    it('should redirect to /login when user is not authenticated', async () => {
      ;(decodeToken as any).mockReturnValue(null)
      setupAndCapture()

      const to = { path: '/main', meta: {} }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe('/login')
    })

    it('should allow access to whitelist pages', async () => {
      ;(decodeToken as any).mockReturnValue(null)
      setupAndCapture()

      const to = { path: '/login', meta: {} }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe(true)
    })

    it('should redirect authenticated user from /login to /main', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'

      setupAndCapture()

      const to = { path: '/login', meta: {} }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe('/main')
    })

    it('should allow access to pages with requiresAuth: false', async () => {
      ;(decodeToken as any).mockReturnValue(null)
      setupAndCapture()

      const to = { path: '/scan', meta: { requiresAuth: false } }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe(true)
    })

    it('should deny admin routes for regular users', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const to = { path: '/main/userdetails', meta: {} }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe('/main')
      expect(ElMessage.error).toHaveBeenCalledWith('您没有权限访问该页面')
    })

    it('should allow admin access to admin routes', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'system_admin'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'admin' }

      setupAndCapture()

      const to = { path: '/main/userdetails', meta: {} }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe(true)
    })

    it('should init auth state when authInitialized is false', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = false
      mockAuthStore.authInfo = null
      mockAuthStore.authInitialized = false

      setupAndCapture()

      const to = { path: '/login', meta: {} }
      const from = { path: '/' }
      await beforeEachCallback(to, from)

      expect(mockInitAuthState).toHaveBeenCalled()
    })

    // [P1/A-2] 契约变化：终态登出走 handleAuthFailure 唯一出口，guards 不再自行
    // silentLogout（红线1）。断言改为 handleAuthFailure 恰 1 次 + silentLogout 0 次
    it('should route terminal auth failure through handleAuthFailure (no direct silentLogout)', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.authInfo = null
      mockGetAuthInfo.mockRejectedValueOnce(new Error('Token expired'))

      setupAndCapture()

      const to = { path: '/main', meta: {}, fullPath: '/main' }
      const from = { path: '/' }
      const result = await beforeEachCallback(to, from)

      expect(result).toBe('/login')
      expect(mockHandleAuthFailure).toHaveBeenCalledTimes(1)
      expect(mockSilentLogout).not.toHaveBeenCalled()
    })
  })

  describe('[M-29] access exp 校验与过期续期', () => {
    /** 构造带数值 exp 的三段式 JWT（btoa 对纯数字 JSON ASCII 安全，无需正则处理） */
    function makeJwt(expSecondsFromNow: number): string {
      const encode = (obj: unknown) => btoa(JSON.stringify(obj))
      return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
        exp: Math.floor(Date.now() / 1000) + expSecondsFromNow,
      })}.sig`
    }

    const routeToMain = { path: '/main', meta: {} }
    const routeFromRoot = { path: '/' }

    it('合法 JWT 已过期且刷新成功 → 续期后继续已登录流程（access_token 写回新值）', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = makeJwt(-60)
      mockAuthStore.authInfo = { auth_id: 1 }
      mockAuthStore.permissionsLoaded = true
      mockRefreshAccessToken.mockResolvedValue('new-access-token')

      setupAndCapture()
      const result = await beforeEachCallback(routeToMain, routeFromRoot)

      expect(mockRefreshAccessToken).toHaveBeenCalledTimes(1)
      expect(mockAuthStore.access_token).toBe('new-access-token')
      expect(result).toBe(true)
      expect(mockSilentLogout).not.toHaveBeenCalled()
    })

    it('合法 JWT 已过期且刷新失败 → 会话真失效（终态），经 handleAuthFailure 登出并转 /login', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = makeJwt(-60)
      mockRefreshAccessToken.mockRejectedValue(new Error('refresh dead'))

      setupAndCapture()
      const result = await beforeEachCallback(routeToMain, routeFromRoot)

      expect(mockRefreshAccessToken).toHaveBeenCalledTimes(1)
      // [P1/A-2] 契约变化：ensureFreshAccess 终态不再自行 silentLogout，
      // 登出唯一出口 handleAuthFailure（红线1）
      expect(mockHandleAuthFailure).toHaveBeenCalledTimes(1)
      expect(mockSilentLogout).not.toHaveBeenCalled()
      expect(result).toBe('/login')
    })

    // [P1/A-2·拍板4] 瞬时故障分级：ensureFreshAccess 刷新遇瞬时错误 → 保留会话、
    // 取消导航、存 pendingRetryRoute、横幅置位（首屏 F5 场景由 App.vue 横幅兜底）
    it('合法 JWT 已过期且刷新遇瞬时错误 → 保留会话取消导航（false）+ 横幅 + pendingRetryRoute', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = makeJwt(-60)
      mockRefreshAccessToken.mockRejectedValue(new Error('network down'))
      mockHandleAuthFailure.mockReturnValue(true) // 瞬时判定（真实实现走 isTransientError）

      setupAndCapture()
      const to = { path: '/main', meta: {}, fullPath: '/main' }
      const result = await beforeEachCallback(to, { path: '/' })

      expect(mockHandleAuthFailure).toHaveBeenCalledTimes(1)
      expect(mockSilentLogout).not.toHaveBeenCalled()
      expect(result).toBe(false)
      expect(mockAuthStore.pendingRetryRoute).toBe('/main')
      expect(mockAuthStore.authInitTransient).toBe(true)
    })

    it('真值但非 JWT 的 token 不触发刷新（交由 401 刷新链兜底，行为向后兼容）', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.authInfo = { auth_id: 1 }
      mockAuthStore.permissionsLoaded = true

      setupAndCapture()
      const result = await beforeEachCallback(routeToMain, routeFromRoot)

      expect(mockRefreshAccessToken).not.toHaveBeenCalled()
      expect(result).toBe(true)
    })

    it('未过期的合法 JWT 不触发刷新（exp 剩余有效期内直接放行）', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = makeJwt(3600)
      mockAuthStore.authInfo = { auth_id: 1 }
      mockAuthStore.permissionsLoaded = true

      setupAndCapture()
      const result = await beforeEachCallback(routeToMain, routeFromRoot)

      expect(mockRefreshAccessToken).not.toHaveBeenCalled()
      expect(result).toBe(true)
    })
  })

  describe('permissions loading (N1)', () => {
    function loginAsValidUser() {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }
      mockAuthStore.userRole = 'regular_user'
    }

    it('should load permissions when permissionsLoaded is false', async () => {
      loginAsValidUser()
      mockAuthStore.permissionsLoaded = false
      setupAndCapture()

      const result = await beforeEachCallback({ path: '/main', meta: {} }, { path: '/' })

      expect(result).toBe(true)
      expect(mockLoadMyPermissions).toHaveBeenCalledTimes(1)
    })

    it('should NOT reload permissions when permissionsLoaded is true even if permissions are empty', async () => {
      // 回归护栏：regular_user 无角色时后端返回 []，但已加载完成，
      // 守卫不得把空权限误判为"未加载"而每次导航重复请求
      loginAsValidUser()
      mockAuthStore.permissionsLoaded = true
      mockAuthStore.permissions = []
      setupAndCapture()

      const result = await beforeEachCallback({ path: '/main', meta: {} }, { path: '/' })

      expect(result).toBe(true)
      expect(mockLoadMyPermissions).not.toHaveBeenCalled()
    })

    it('should NOT reload permissions when already loaded with non-empty permissions', async () => {
      loginAsValidUser()
      mockAuthStore.permissionsLoaded = true
      mockAuthStore.permissions = ['asset:read']
      setupAndCapture()

      const result = await beforeEachCallback({ path: '/main', meta: {} }, { path: '/' })

      expect(result).toBe(true)
      expect(mockLoadMyPermissions).not.toHaveBeenCalled()
    })
  })

  describe('afterEach hook', () => {
    it('should set page title from route meta', () => {
      setupAndCapture()
      afterEachCallback({ path: '/main', meta: { title: '首页' } })
      expect(mockSetPageTitle).toHaveBeenCalledWith('首页')
    })

    it('should generate breadcrumbs', () => {
      setupAndCapture()
      afterEachCallback({ path: '/main/assetdetails', meta: {} })
      expect(mockSetBreadcrumbs).toHaveBeenCalled()
    })

    it('should disable loading after navigation', () => {
      setupAndCapture()
      afterEachCallback({ path: '/main', meta: {} })
      expect(mockSetLoading).toHaveBeenCalledWith(false)
    })

    // ===== BF-078 · 分组页会话失效裁决（需求3）=====
    it('落点出 /main/assetdetails 子树且有待恢复旗 → 清空会话快照', () => {
      mockSessionStore.pendingRestore = true
      setupAndCapture()
      afterEachCallback({ path: '/main', meta: {} })
      expect(mockSessionStore.clear).toHaveBeenCalledTimes(1)
    })

    it('落点仍在 /main/assetdetails 子树（兄弟记录 form/detail 同前缀）→ 保留恢复旗', () => {
      mockSessionStore.pendingRestore = true
      setupAndCapture()
      afterEachCallback({ path: '/main/assetdetails/RC-1/assetform', meta: {} })
      expect(mockSessionStore.clear).not.toHaveBeenCalled()
    })

    it('无待恢复旗 → 不动会话', () => {
      mockSessionStore.pendingRestore = false
      setupAndCapture()
      afterEachCallback({ path: '/main', meta: {} })
      expect(mockSessionStore.clear).not.toHaveBeenCalled()
    })
  })

  describe('roleWhitelist — system_admin only routes', () => {
    it.each([
      '/main/assettypedetails',
      '/main/storagedetails',
      '/main/contractdetails',
      '/main/userdetails',
      '/main/departmentdetails',
      '/main/departmentmanagement',
      '/main/departmentmanagement/userform',
      '/main/departmentmanagement/userbatchimport',
      '/main/departmentmanagement/departmentbatchimport',
      // [M-32 受控例外] 死条目 '/main/system' 移除：全仓无此前缀路由，断言改用真实路径
    ])('should allow system_admin on %s', async (path) => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'system_admin'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'admin' }

      setupAndCapture()

      const result = await beforeEachCallback({ path, meta: {} }, { path: '/' })
      expect(result).toBe(true)
    })

    it.each([
      '/main/assettypedetails',
      '/main/userdetails',
      '/main/departmentdetails',
      '/main/departmentmanagement',
      '/main/departmentmanagement/userform',
      '/main/departmentmanagement/userbatchimport',
      '/main/departmentmanagement/departmentbatchimport',
    ])('should deny regular_user on %s', async (path) => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback({ path, meta: {} }, { path: '/' })
      expect(result).toBe('/main')
    })

    it('should deny dept_manager on /main/departmentmanagement [I-7]', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'dept_manager'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'mgr' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/departmentmanagement', meta: {} },
        { path: '/' },
      )
      expect(result).toBe('/main')
    })

    it('meta.requiredMinRole=system_admin 拦截 dept_manager（子路由独立加固）[I-7]', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'dept_manager'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'mgr' }

      setupAndCapture()

      const result = await beforeEachCallback(
        {
          path: '/main/departmentmanagement/userform',
          meta: { requiredMinRole: 'system_admin' },
        },
        { path: '/' },
      )
      expect(result).toBe('/main')
    })
  })

  describe('roleWhitelist — dept_manager + system_admin routes', () => {
    it.each([
      '/main/damagedassetdetails',
      '/main/damagedassetbasicdetails',
      '/main/unregisteredassetdetails',
      '/main/unregisteredassetbasicdetails',
    ])('should allow dept_manager on %s', async (path) => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'dept_manager'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'mgr' }

      setupAndCapture()

      const result = await beforeEachCallback({ path, meta: {} }, { path: '/' })
      expect(result).toBe(true)
    })

    it('should deny regular_user on damagedassetdetails', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/damagedassetdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe('/main')
    })

    // 【BF-251 方案 A】未登记资产前缀白名单开放至 asset_admin（对齐后端 §4.5
    // list/retrieve IsAssetAdminOrAbove）；审批语义由按钮级 canHandleUnregistered
    // 承载，路由前缀不单独承载审批。
    it.each(['/main/unregisteredassetdetails', '/main/unregisteredassetbasicdetails'])(
      'should allow asset_admin on %s（BF-251）',
      async (path) => {
        ;(decodeToken as any).mockReturnValue('valid-token')
        mockAuthStore.isLoggedIn = true
        mockAuthStore.access_token = 'valid-token'
        mockAuthStore.userRole = 'asset_admin'
        mockAuthStore.authInfo = { auth_id: 1, auth_username: 'aa' }

        setupAndCapture()

        const result = await beforeEachCallback({ path, meta: {} }, { path: '/' })
        expect(result).toBe(true)
      },
    )

    it.each(['/main/unregisteredassetdetails', '/main/unregisteredassetbasicdetails'])(
      'should deny auditor on %s（BF-251 仍排除）',
      async (path) => {
        ;(decodeToken as any).mockReturnValue('valid-token')
        mockAuthStore.isLoggedIn = true
        mockAuthStore.access_token = 'valid-token'
        mockAuthStore.userRole = 'auditor'
        mockAuthStore.authInfo = { auth_id: 1, auth_username: 'au' }

        setupAndCapture()

        const result = await beforeEachCallback({ path, meta: {} }, { path: '/' })
        expect(result).toBe('/main')
      },
    )
  })

  describe('roleWhitelist — auditor routes', () => {
    it('should allow auditor on /main/auditlogdetails', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'auditor'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'auditor' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/auditlogdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should deny regular_user on /main/auditlogdetails', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/auditlogdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe('/main')
    })
  })

  describe('checkRoleAccess — unlisted routes default to open', () => {
    it('should allow any authenticated role on /main/assetdetails', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/assetdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should allow any role on /main/outassetdetails', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/outassetdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe(true)
    })
  })

  describe('checkRoleAccess — longest prefix matching', () => {
    it('should match /main/userdetails before /main', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/userdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe('/main')
    })

    it('should match /main/damagedassetdetails prefix for nested paths', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/damagedassetdetails/some-detail', meta: {} },
        { path: '/' },
      )
      expect(result).toBe('/main')
    })
  })

  describe('breadcrumbs', () => {
    // route.matched 形态 helper：vue-router 5 在 addRoute 时已把相对子路径归一化为绝对路径
    const mk = (path: string, title?: string) => ({
      path,
      meta: title ? { title } : {},
    })

    it('should include 首页 as first breadcrumb for /main', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main',
        meta: {},
        matched: [mk('/'), mk('/main')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg[0]).toEqual({ name: '首页', path: '/main' })
    })

    it('should only include 首页 for /main path', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main',
        meta: {},
        matched: [mk('/'), mk('/main')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toHaveLength(1)
    })

    it('should derive breadcrumb chain from matched meta for /main/assetdetails', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/assetdetails',
        meta: { title: '资产详情' },
        matched: [mk('/'), mk('/main'), mk('/main/assetdetails', '资产管理')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '资产管理', path: '/main/assetdetails' },
      ])
    })

    it('should include 角色管理 for /main/roledetails (从 meta 派生，新增路由自动生效)', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/roledetails',
        meta: { title: '角色管理' },
        matched: [mk('/'), mk('/main'), mk('/main/roledetails', '角色管理')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '角色管理', path: '/main/roledetails' },
      ])
    })

    it('should include 账号管理 for /main/authusermanage (从 meta 派生，新增路由自动生效)', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/authusermanage',
        meta: { title: '账号管理' },
        matched: [mk('/'), mk('/main'), mk('/main/authusermanage', '账号管理')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '账号管理', path: '/main/authusermanage' },
      ])
    })

    it('should include 员工管理 for /main/userdetails', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/userdetails',
        meta: { title: '员工管理' },
        matched: [mk('/'), mk('/main'), mk('/main/userdetails', '员工管理')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '员工管理', path: '/main/userdetails' },
      ])
    })

    it('should include 通讯录管理 for /main/departmentmanagement', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/departmentmanagement',
        meta: { title: '通讯录管理' },
        matched: [mk('/'), mk('/main'), mk('/main/departmentmanagement', '通讯录管理')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '通讯录管理', path: '/main/departmentmanagement' },
      ])
    })

    it('should include 合同管理 for /main/contractdetails', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/contractdetails',
        meta: { title: '合同管理' },
        matched: [mk('/'), mk('/main'), mk('/main/contractdetails', '合同管理')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '合同管理', path: '/main/contractdetails' },
      ])
    })

    it('should skip dynamic param level for /main/assetdetails/AST-123', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/assetdetails/AST-123',
        meta: {},
        matched: [
          mk('/'),
          mk('/main'),
          mk('/main/assetdetails', '资产管理'),
          mk('/main/assetdetails/:asset_code?', '资产详情'),
        ],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([
        { name: '首页', path: '/main' },
        { name: '资产管理', path: '/main/assetdetails' },
      ])
      // 参数值与参数级 title 均不得出现在面包屑中
      const names = callArg.map((c: { name: string }) => c.name)
      expect(names).not.toContain('AST-123')
      expect(names).not.toContain('资产详情')
    })

    it('should skip levels without meta.title', () => {
      setupAndCapture()
      afterEachCallback({
        path: '/main/nottitled',
        meta: {},
        matched: [mk('/'), mk('/main'), mk('/main/nottitled')],
      })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toHaveLength(1)
    })

    it('should degrade to 首页 only when matched is absent (防御: 裸路由对象)', () => {
      setupAndCapture()
      // 旧式裸对象调用（无 matched 字段）——?? [] 防御分支，不得抛错
      afterEachCallback({ path: '/main/assetdetails', meta: {} })

      const callArg = mockSetBreadcrumbs.mock.calls[0][0]
      expect(callArg).toEqual([{ name: '首页', path: '/main' }])
    })
  })

  describe('login redirect', () => {
    it('should redirect authenticated user away from /login to /main', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'

      setupAndCapture()

      const result = await beforeEachCallback({ path: '/login', meta: {} }, { path: '/main' })
      expect(result).toBe('/main')
    })

    it('should show warning when unauthenticated user tries to access protected route', async () => {
      ;(decodeToken as any).mockReturnValue(null)
      setupAndCapture()

      const result = await beforeEachCallback({ path: '/main', meta: {} }, { path: '/' })
      expect(result).toBe('/login')
      expect(ElMessage.warning).toHaveBeenCalledWith('请先登录')
    })

    // [P1/A-2] 契约变化：普通 Error（非 AxiosError）→ isTransientError=false → 终态，
    // 登出走 handleAuthFailure 唯一出口（guards 不再自行 silentLogout）
    it('should redirect to /login on guard error', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.authInfo = null
      mockGetAuthInfo.mockRejectedValueOnce(new Error('Network error'))

      setupAndCapture()

      const result = await beforeEachCallback({ path: '/main', meta: {} }, { path: '/' })
      expect(result).toBe('/login')
      expect(mockHandleAuthFailure).toHaveBeenCalledTimes(1)
      expect(mockSilentLogout).not.toHaveBeenCalled()
      expect(ElMessage.error).toHaveBeenCalledWith('登录已过期，请重新登录')
    })

    // [P1/A-2·验收] 瞬时路径（handleAuthenticated 内 getAuthInfo 抛无 response 的
    // AxiosError）：silentLogout 0 次、取消导航、横幅 + pendingRetryRoute 置位。
    // 注：guards.spec 用 mock store（handleAuthFailure 为 mock，瞬时语义以
    // mockReturnValue(true) 注入）；真实 isTransientError 对 AxiosError 的判定由
    // stores/auth.spec 与 utils/requestErrors 单测覆盖
    it('transient auth failure cancels navigation with banner + pendingRetryRoute (zero silentLogout)', async () => {
      ;(decodeToken as any).mockReturnValue('valid-token')
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.authInfo = null
      const transientErr = Object.assign(new Error('Network Error'), {
        code: 'ERR_BAD_REQUEST',
        isAxiosError: true,
      })
      mockGetAuthInfo.mockRejectedValueOnce(transientErr)
      mockHandleAuthFailure.mockReturnValue(true)

      setupAndCapture()

      const to = { path: '/main', meta: {}, fullPath: '/main' }
      const result = await beforeEachCallback(to, { path: '/' })

      expect(result).toBe(false) // 取消导航
      expect(mockSilentLogout).not.toHaveBeenCalled()
      expect(mockHandleAuthFailure).toHaveBeenCalledTimes(1)
      expect(mockAuthStore.pendingRetryRoute).toBe('/main')
      expect(mockAuthStore.authInitTransient).toBe(true)
    })

    // [P1/A-2·验收] initAuthState 瞬时重抛冒泡至最外层 catch：保留会话取消导航。
    // 现有 :789-801 用例用普通 Error（终态）测不到瞬时路径，此用例补上
    it('initAuthState transient rethrow cancels navigation via outermost catch (zero silentLogout)', async () => {
      mockAuthStore.authInitialized = false
      mockAuthStore.isLoggedIn = false
      mockAuthStore.access_token = null
      const transientErr = Object.assign(new Error('Network Error'), {
        code: 'ERR_NETWORK',
        isAxiosError: true,
      })
      mockInitAuthState.mockRejectedValueOnce(transientErr)
      mockHandleAuthFailure.mockReturnValue(true) // 瞬时判定（真实实现走 isTransientError）

      setupAndCapture()

      const to = { path: '/main', meta: {}, fullPath: '/main' }
      const result = await beforeEachCallback(to, { path: '/' })

      expect(result).toBe(false) // 取消导航：首屏由 App.vue 横幅兜底
      expect(mockSilentLogout).not.toHaveBeenCalled()
      // 红线1：最外层 catch 亦只调 handleAuthFailure 取布尔（不自行登出、不自行判瞬时）
      expect(mockHandleAuthFailure).toHaveBeenCalledTimes(1)
      expect(mockAuthStore.pendingRetryRoute).toBe('/main')
      expect(mockAuthStore.authInitTransient).toBe(true)
    })
  })

  describe('app state initialization', () => {
    it('should set loading to true before guard runs', async () => {
      ;(decodeToken as any).mockReturnValue(null)
      setupAndCapture()

      await beforeEachCallback({ path: '/login', meta: {} }, { path: '/' })

      expect(mockSetLoading).toHaveBeenCalledWith(true)
    })
  })

  describe('superuser bypass — is_superuser in store', () => {
    it('should allow superuser access to system_admin-only routes even with role=regular_user', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.isSuperuser = true
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'whdtadmin' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/userdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should allow superuser access to admin routes ([M-32 受控例外] 改用真实路径)', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.isSuperuser = true
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'whdtadmin' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/departmentmanagement', meta: {} },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should deny non-superuser with role=regular_user on admin routes', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.isSuperuser = false
      mockAuthStore.authInfo = { auth_id: 2, auth_username: 'normal' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/userdetails', meta: {} },
        { path: '/' },
      )
      expect(result).toBe('/main')
      expect(ElMessage.error).toHaveBeenCalledWith('您没有权限访问该页面')
    })
  })

  describe('requiredMinRole — meta-based role check', () => {
    it('should deny regular_user when requiredMinRole is asset_admin', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/assets/A001/recycle', meta: { requiredMinRole: 'asset_admin' } },
        { path: '/' },
      )
      expect(result).toBe('/main')
      expect(ElMessage.error).toHaveBeenCalledWith('您没有权限访问该页面')
    })

    it('should allow asset_admin when requiredMinRole is asset_admin', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'asset_admin'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/assets/A001/recycle', meta: { requiredMinRole: 'asset_admin' } },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should deny dept_manager when requiredMinRole is system_admin', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'dept_manager'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/userdetails', meta: { requiredMinRole: 'system_admin' } },
        { path: '/' },
      )
      expect(result).toBe('/main')
      expect(ElMessage.error).toHaveBeenCalledWith('您没有权限访问该页面')
    })

    it('should deny regular_user when requiredMinRole is auditor', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/auditlogdetails', meta: { requiredMinRole: 'auditor' } },
        { path: '/' },
      )
      expect(result).toBe('/main')
      expect(ElMessage.error).toHaveBeenCalledWith('您没有权限访问该页面')
    })

    it('should allow auditor when requiredMinRole is auditor', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'auditor'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/auditlogdetails', meta: { requiredMinRole: 'auditor' } },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should allow regular_user for operationlogdetails and lock real route meta [P2-05]', async () => {
      // 锚定真实路由配置(与 RBAC 矩阵对齐): 配置若被回改为 auditor, 此断言先红
      const opLogRoute = routesMainSystem.find((r) => r.name === 'OperationLogDetails')
      expect(opLogRoute?.meta?.requiredMinRole).toBe('regular_user')

      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'test' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/operationlogdetails', meta: opLogRoute?.meta ?? {} },
        { path: '/' },
      )
      expect(result).toBe(true)
    })

    it('should allow superuser to bypass requiredMinRole check', async () => {
      mockAuthStore.isLoggedIn = true
      mockAuthStore.access_token = 'valid-token'
      mockAuthStore.userRole = 'regular_user'
      mockAuthStore.isSuperuser = true
      mockAuthStore.authInfo = { auth_id: 1, auth_username: 'whdtadmin' }

      setupAndCapture()

      const result = await beforeEachCallback(
        { path: '/main/userdetails', meta: { requiredMinRole: 'system_admin' } },
        { path: '/' },
      )
      expect(result).toBe(true)
    })
  })
})

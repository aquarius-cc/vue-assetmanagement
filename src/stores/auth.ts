/**
 * @file 用户认证 Store（双认证通道），负责登录、登出、Token 管理与 RBAC 角色解析
 * @module stores/auth
 * @exports
 *   - useAuthStore: 用户认证状态 Store
 * @description
 *   双认证通道（与后端 authentication.py / views.py 契约一致，DR-1）：
 *   - bearer 通道（移动端）：access/refresh 经 XOR 混淆持久化到 localStorage
 *     （[M-35] 混淆非加密，不构成安全边界；Web 端由 httpOnly Cookie 承担边界）
 *   - cookie 通道（PC）：HttpOnly Cookie 承载，token 仅存内存（供 WS），
 *     localStorage 仅保留非敏感的 authInfo；刷新/验证走 refresh 端点
 * @callers
 *   - views/LogIn.vue
 *   - router/guards.ts
 *   - composables/usePermission.ts
 *   - composables/useDashboardPage.ts
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { authAPI } from '@/api/auth'
import { ElMessage } from 'element-plus'
import type {
  LoginForm,
  AuthInfo,
  ChangePasswordRequest,
  PasswordChangeResult,
} from '@/types/authuser'
import { encodeToken, decodeToken, removeToken, clearAllAuthTokens } from '@/utils/tokenObfuscator'
import { setInMemoryAccessToken, clearInMemoryAccessToken } from '@/utils/tokenMemory'
import { detectAuthChannel } from '@/utils/device'
import type { AuthChannel } from '@/utils/device'
import { refreshAccessToken } from '@/utils/tokenRefresh'
import { getErrorMessage } from '@/utils/errorHandler'
import { permissionsAPI } from '@/api/permissions'
import type { DataScope } from '@/types/permission'
import { DEFAULT_ROLE } from '@/constants/roles'
import { decodeJWTPayload } from '@/utils/decodeJwt'
import { logError, logWarn, resetTraceId } from '@/utils/logger'
import { clearAllCache, setCacheIdentityScope } from '@/api/request'
import { isTransientError, classifyAuthFailure } from '@/utils/requestErrors'

// [P1/A-2] 认证失败判定去重：同一 error 对象引用只判定一次（防 getAuthInfo→guard 链
// 对同一错误二次 silentLogout/二次日志）。必须 keyed 在原始对象引用上——调用方
// 复用原对象再抛（不得 new Error），否则身份断裂使去重失效。
const handledAuthErrors = new WeakSet<object>()

export const useAuthStore = defineStore('AuthUser', () => {
  const authInfo = ref<AuthInfo | null>(null) // 认证用户信息
  const isLoggedIn = ref(false) // 登录状态
  const access_token = ref<string | null>(null) // 访问令牌（cookie 通道仅内存）
  const refresh_token = ref<string | null>(null) // 刷新令牌（cookie 通道为 null，HttpOnly）
  const userRole = ref<string>(DEFAULT_ROLE) // RBAC 角色
  const userDepartmentCode = ref<string | null>(null) // RBAC 部门编码
  const isSuperuser = ref(false) // 是否超级管理员（bearer 从 JWT，cookie 从 profile）

  // ===== RBAC 权限码与数据范围 =====
  const permissions = ref<string[]>([]) // 权限码列表，如 ['asset:read', 'asset:create']
  const dataScope = ref<DataScope | null>(null) // 数据范围

  // 防重入：避免并发请求重复加载权限
  let _permPromise: Promise<void> | null = null

  // N1: 权限是否已加载完成。仅加载成功后置 true
  const permissionsLoaded = ref(false)

  // 初始化是否已完成（避免守卫/登录页重复触发 initAuthState）
  const authInitialized = ref(false)

  // [P1/A-2·拍板4/A1] 首屏瞬时故障状态（横幅驱动，与 pendingRetryRoute 同生同灭）：
  // authInitTransient=true → App.vue 渲染「网络连接异常，无法验证登录状态 [重试]」横幅
  const authInitTransient = ref(false)
  // 被取消导航的目标路由（to.fullPath）：横幅重试成功后 router.replace 回目标页
  const pendingRetryRoute = ref<string | null>(null)

  /**
   * [P1/A-2] 认证失败唯一决策出口（红线1：登出只发生在这一处）。
   * @returns true = 瞬时故障（保留会话，可重试）；false = 终态失效（已静默登出）
   *
   * WeakSet 以**原始 error 对象引用**为键去重：同一错误沿 getAuthInfo→guard 冒泡链
   * 二次进入时直接返回缓存判定，不重复 silentLogout/logError。调用方必须复用原
   * 对象再抛（变异 message 可以），不得 new Error——否则身份断裂，去重失效。
   * 非对象错误（如 JSON.parse 的 SyntaxError 亦为对象；纯 string/number）恒终态。
   *
   * [BF-228/6-1] 三态化（R1 收口，BF-225 边界①）：classifyAuthFailure 取代
   * isTransientError 布尔判定——'canceled' 与 'terminal' 均归 false（非瞬时），
   * 布尔契约与旧实现逐位一致（三守卫点 guards.ts:176/201/260 不动）。
   * ⚠️ 认证链当前无 AbortSignal → 'canceled' 分支不可达（纯语义补全）；
   * 将来给认证链接线取消信号时，须升级为 kind 分支（canceled 不得登出/不得重试）。
   */
  function handleAuthFailure(error: unknown, scope: string): boolean {
    const transient = classifyAuthFailure(error) === 'transient'
    const isObj = typeof error === 'object' && error !== null
    if (!isObj || !handledAuthErrors.has(error as object)) {
      if (isObj) handledAuthErrors.add(error as object)
      if (transient) {
        // logWarn 第 3 参为 context（LogContext），非 err——error 包进 context 对象保留诊断信息
        logWarn('stores/auth', `${scope}：瞬时故障，保留会话`, { error })
      } else {
        logError('stores/auth', `${scope}：会话失效`, error)
        silentLogout()
      }
    }
    return transient
  }

  /**
   * 重置认证状态（logout/silentLogout 共用，DR-1）
   */
  function resetAuthState(): void {
    authInfo.value = null
    isLoggedIn.value = false
    access_token.value = null
    refresh_token.value = null
    userRole.value = DEFAULT_ROLE
    userDepartmentCode.value = null
    isSuperuser.value = false
    permissions.value = []
    dataScope.value = null
    permissionsLoaded.value = false
    _permPromise = null
    clearAllAuthTokens()
    clearInMemoryAccessToken()
    localStorage.removeItem('authInfo')
    localStorage.removeItem('myPermissions')
    // [MA-01] 会话失效：全量清请求缓存（epoch 防在途回填）+ 清降级信号 + 身份 scope 归零
    clearAllCache()
    setCacheIdentityScope('')
    // [M-RC-11] 会话级 trace_id 随认证态一并重置（logout/silentLogout 共用，DR-1）
    resetTraceId()
    // [P1/A-2] 瞬时故障状态与 pendingRetryRoute 同生同灭：任何登出（含 silentLogout）
    // 一并清空，防下次误跳旧路由
    authInitTransient.value = false
    pendingRetryRoute.value = null
  }

  // ===== 私有 helper（复用 DR-1） =====

  /**
   * RBAC：从 JWT 解析权威字段（后端 inject_rbac_claims 注入，DR-1）
   */
  function applyRbacFromJwt(access: string | null): void {
    const payload = decodeJWTPayload(access)
    if (!payload) return
    userRole.value = (payload.role as string) || DEFAULT_ROLE
    userDepartmentCode.value = (payload.department_code as string) || null
    isSuperuser.value = payload.is_superuser === true
  }

  /**
   * 按通道持久化 Token：bearer 落 localStorage；cookie 仅内存 + 清除历史
   */
  function persistTokensAfterLogin(channel: AuthChannel, access: string, refresh: string): void {
    if (channel === 'bearer') {
      refresh_token.value = refresh
      encodeToken('access_token', access)
      encodeToken('refresh_token', refresh)
      return
    }
    // cookie 通道：token 仅内存（HttpOnly 已接管持久化），清除历史 bearer token
    refresh_token.value = null
    setInMemoryAccessToken(access)
    removeToken('access_token')
    removeToken('refresh_token')
  }

  /**
   * 从本地缓存恢复权限（降级用，守卫会联网刷新）
   */
  function restoreCachedPermissions(): void {
    const savedPermsStr = decodeToken('myPermissions')
    if (!savedPermsStr) return
    try {
      const savedPerms = JSON.parse(savedPermsStr) as {
        permissions: string[]
        data_scope: DataScope
      }
      permissions.value = savedPerms.permissions
      dataScope.value = savedPerms.data_scope
    } catch {
      permissions.value = []
      dataScope.value = null
    }
  }

  /**
   * bearer 通道：从混淆存储恢复会话（[M-35] XOR 混淆非加密）
   */
  async function restoreBearerSession(): Promise<boolean> {
    const savedAuthInfoStr = decodeToken('authInfo')
    const savedAccessToken = decodeToken('access_token')
    const savedRefreshToken = decodeToken('refresh_token')
    if (!savedAuthInfoStr || !savedAccessToken || !savedRefreshToken) {
      return false
    }
    try {
      const restoredAuthInfo: AuthInfo = JSON.parse(savedAuthInfoStr)
      authInfo.value = restoredAuthInfo
      access_token.value = savedAccessToken
      refresh_token.value = savedRefreshToken
      isLoggedIn.value = true
      // [MA-01] 缓存身份 scope：会话恢复与登录同口径（工号单维）
      setCacheIdentityScope(restoredAuthInfo.auth_username)
      restoreCachedPermissions()
      applyRbacFromJwt(savedAccessToken)
      return true
    } catch (error) {
      // [P1/A-2] JSON 解析失败为非 Axios 错误 → handleAuthFailure 判终态登出（红线1：
      // 唯一出口，无豁免条款）；瞬时（理论不可达，解析无网络）保留会话由上层重试
      handleAuthFailure(error, '恢复用户状态失败')
      return false
    }
  }

  /**
   * cookie 通道：HttpOnly Cookie 无法被 JS 读取，通过 refresh 验证会话并取 access
   */
  async function verifyCookieSession(): Promise<boolean> {
    try {
      const access = await refreshAccessToken('cookie')
      access_token.value = access
      await getAuthInfo()
      return isLoggedIn.value
    } catch (error) {
      // [P1/A-2] 瞬时：重抛原错误（复用原对象引用，WeakSet 去重跨层生效），由
      // initAuthState 入口 → guard 最外层 catch 统一走「横幅 + 取消导航」；
      // 终态：handleAuthFailure 已登出，吞错返回 false（守卫回落 /login）
      if (isTransientError(error)) throw error
      handleAuthFailure(error, 'Cookie 会话验证失败')
      return false
    }
  }

  /**
   * 用户登录（双通道：登录响应均含 access/refresh，按通道决定持久化策略）
   * @param loginData 登录表单数据
   */
  const login = async (loginData: LoginForm) => {
    try {
      const response = await authAPI.login({
        auth_username: loginData.auth_username,
        password: loginData.password,
      })

      if (response.code !== 0) {
        return { success: false, message: response.message || '登录失败' }
      }

      const channel = detectAuthChannel()
      const authUserData: AuthInfo = {
        auth_id: response.data.user.auth_id,
        auth_username: response.data.user.auth_username,
        isactive: response.data.user.auth_is_active,
      }

      authInfo.value = authUserData
      isLoggedIn.value = true
      access_token.value = response.data.access
      // [MA-01] 缓存身份 scope：工号单维（登录即接线，防止前会话缓存按旧身份命中）
      setCacheIdentityScope(authUserData.auth_username)

      // RBAC: 从 JWT 解析（login 响应始终含 access token，双通道可用）
      applyRbacFromJwt(response.data.access)
      // [M-RC-11] 新会话重置 trace_id（登出时已 reset，登录成功再归零一次保证幂等）
      resetTraceId()
      persistTokensAfterLogin(channel, response.data.access, response.data.refresh)

      // 非敏感用户信息始终持久化（供 WS jobcode、记住用户名等场景）
      encodeToken('authInfo', JSON.stringify(authUserData))

      // [P1/A-2] 登录成功：清瞬时故障横幅位与 pendingRetryRoute（同生同灭的另一半，
      // 防登录成功后误跳旧路由）
      authInitTransient.value = false
      pendingRetryRoute.value = null

      // 登录成功后加载权限（不 await，避免阻塞登录返回）
      void loadMyPermissions()
      return { success: true, message: '登录成功' }
    } catch (error) {
      logError('stores/auth', '登录失败', error)
      // [B-36] 收编 utils/errorHandler 唯一实现：AxiosError 优先取后端 message，
      // 原本地实现把 instanceof Error 判在 axios 分支之前，导致恒返回 axios 英文 message
      return {
        success: false,
        message: getErrorMessage(error, '登录失败，请检查用户名和密码或后端服务器状态'),
      }
    }
  }

  /**
   * 用户退出登录（完整流程）
   * @description 双通道：bearer 传 refresh 作废；cookie 空 body 由后端读 Cookie 并清除
   * @param silent 为 true 时抑制成功/异常提示（改密后静默登出复用）
   */
  const logout = async (silent = false) => {
    try {
      const channel = detectAuthChannel()
      const token = refresh_token.value || decodeToken('refresh_token')

      if (channel === 'cookie' || token) {
        await authAPI.logout(token || undefined)
        if (!silent) ElMessage.success('退出成功')
      } else {
        logWarn('stores/auth', '退出登录时未找到 refresh_token，仅清除本地状态')
        if (!silent) ElMessage.success('已退出登录')
      }
    } catch (error) {
      logError('stores/auth', '退出登录接口异常，仍清除本地状态', error)
      if (!silent) ElMessage.warning('退出登录时服务端通信异常，已清除本地状态')
    } finally {
      resetAuthState()
    }
  }

  /**
   * 修改当前用户密码
   * @description 成功后后端已吊销全部 refresh token，故立即静默登出（含清 Cookie）
   */
  const changePassword = async (data: ChangePasswordRequest): Promise<PasswordChangeResult> => {
    const result = await authAPI.changePassword(data)
    if (result.success) await logout(true)
    return result
  }

  /**
   * 静默退出登录（仅清除本地状态，不调用后端 API）
   */
  const silentLogout = () => {
    resetAuthState()
  }

  /**
   * 初始化认证状态（异步，通道感知）
   * @description
   *   - bearer 通道：从 localStorage 恢复
   *   - cookie 通道：refresh 端点验证会话并获取 access（供 WS），再拉取 profile
   *   - [P1/A-2] 入口**不提前置 authInitialized=true**（原 :284 提前置位导致瞬时
   *     故障后本会话不再重验、强制登出且不自愈）：成功→置 true；瞬时→不置位、
   *     清横幅位、重抛原错误（guard 最外层 catch 走「横幅 + 取消导航 + pendingRetryRoute」）；
   *     终态→handleAuthFailure 已登出，置 true 返回 false
   * @returns 是否成功恢复登录状态
   */
  const initAuthState = async (): Promise<boolean> => {
    if (authInitialized.value) return isLoggedIn.value

    const channel = detectAuthChannel()
    try {
      const restored =
        channel === 'cookie' ? await verifyCookieSession() : await restoreBearerSession()
      authInitialized.value = true
      authInitTransient.value = false
      return restored
    } catch (error) {
      // 瞬时：verifyCookieSession 重抛的 AxiosError（无 response）在此冒泡——
      // 不置 authInitialized（下次导航/横幅重试可重验），清终态残留，重抛供 guard 判定
      if (isTransientError(error)) {
        authInitTransient.value = true
        pendingRetryRoute.value = null // 目标路由由 guard 侧存 to.fullPath（store 拿不到 to）
        throw error
      }
      // 终态：内层（verifyCookieSession/restoreBearerSession）已经 handleAuthFailure 登出，
      // 此处仅兜底未覆盖路径；置 true 使守卫不再重复初始化
      handleAuthFailure(error, '初始化认证状态失败')
      authInitialized.value = true
      return false
    }
  }

  /**
   * 更新认证信息
   * @param newAuthInfo 新的认证信息（部分更新）
   */
  const updateAuthInfo = (newAuthInfo: Partial<AuthInfo>) => {
    if (authInfo.value) {
      authInfo.value = { ...authInfo.value, ...newAuthInfo }
      encodeToken('authInfo', JSON.stringify(authInfo.value))
    }
  }

  /**
   * 获取当前用户信息（同步 RBAC 权威字段）
   * @description 调用 GET /api/auth/profile/，profile 返回 role/department_code/is_superuser
   */
  const getAuthInfo = async () => {
    try {
      const res = await authAPI.getCurrentUserProfile()
      if (res) {
        const userData: AuthInfo = {
          auth_id: res.auth_id,
          auth_username: res.auth_username,
          isactive: res.auth_is_active,
        }
        authInfo.value = userData
        encodeToken('authInfo', JSON.stringify(userData))
        // [MA-01] 缓存身份 scope：profile 刷新与登录同口径（工号单维）
        setCacheIdentityScope(userData.auth_username)
        // RBAC 权威字段来自 profile（后端 DR-1 resolve_role_info 唯一实现）
        userRole.value = (res.role as string) || DEFAULT_ROLE
        userDepartmentCode.value = (res.department_code as string) || null
        isSuperuser.value = res.is_superuser === true
        isLoggedIn.value = true
        void loadMyPermissions()
      }
    } catch (error) {
      // [P1/A-2] 红线1：登出唯一出口 handleAuthFailure（瞬时保留会话）；红线2：
      // 复用**原 error 对象**（WeakSet 同引用去重要求），仅变异 message——
      // 不得 new Error，否则身份断裂使 guard 侧去重失效（双次 silentLogout）
      handleAuthFailure(error, '获取用户信息失败')
      if (error instanceof Error) error.message = '获取用户信息失败'
      throw error
    }
  }

  /**
   * 加载当前用户的权限码列表与数据范围
   * @description 调用 GET /api/v1/auth/my-permissions/
   */
  const loadMyPermissions = async (): Promise<void> => {
    if (_permPromise) return _permPromise
    _permPromise = (async () => {
      permissionsLoaded.value = false
      try {
        const res = await permissionsAPI.getMyPermissions()
        permissions.value = res.permissions
        dataScope.value = res.data_scope
        // 安全边界:此处为 XOR 混淆(非加密),真正安全依赖 httpOnly cookie + CSP + 短生命周期 JWT
        encodeToken('myPermissions', JSON.stringify(res))
        permissionsLoaded.value = true
      } catch (error) {
        logError('stores/auth', '加载权限失败', error)
        permissions.value = []
        dataScope.value = null
        ElMessage.warning('权限加载失败，部分功能可能不可用')
      } finally {
        _permPromise = null
      }
    })()
    return _permPromise
  }

  return {
    // 状态
    authInfo,
    isLoggedIn,
    access_token,
    refresh_token,
    userRole,
    userDepartmentCode,
    isSuperuser,
    permissions,
    dataScope,
    permissionsLoaded,
    authInitialized,
    authInitTransient,
    pendingRetryRoute,

    // 操作方法
    login,
    logout,
    changePassword,
    silentLogout,
    initAuthState,
    handleAuthFailure,
    updateAuthInfo,
    getAuthInfo,
    loadMyPermissions,
  }
})

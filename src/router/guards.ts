/**
 * @file 路由守卫配置，包含认证检查、RBAC 角色权限校验与面包屑导航生成
 * @module src/router/guards
 * @exports
 *   - setupAuthGuard: 注册路由全局前置守卫与后置钩子
 * @callers
 *   - @/router/index
 * @dependsOn
 *   - vue-router (Router, RouteLocationNormalized)
 *   - @/stores/auth, @/stores/app, @/stores/groupedAssetSession
 *   - @/utils/tokenObfuscator (decodeToken)
 *   - element-plus (ElMessage)
 */

import type { Router, RouteLocationNormalized } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { useGroupedAssetSession } from '@/stores/groupedAssetSession'
import { ElMessage } from 'element-plus'
import { ROLE_CODES, roleMeetsMinRole } from '@/constants/roles'
import { decodeJWTPayload } from '@/utils/decodeJwt'
import { refreshAccessToken } from '@/utils/tokenRefresh'
import { detectAuthChannel } from '@/utils/device'

// 不需要认证的页面白名单
const whiteList = ['/login']

// RBAC 路由-角色白名单
// key: 路由路径前缀, value: 允许访问的角色列表
// 未列出的路由默认所有已认证角色可访问
// 注意：静态路由的权限由 roleWhitelist 前缀匹配 + meta.requiredMinRole 双重保护
// [M-32] 导出供 guards-write-deny.spec 负向断言（死条目防回归：已删前缀不得再命中）
export const roleWhitelist: Record<string, string[]> = {
  // 系统配置：仅系统管理员
  '/main/assettypedetails': [ROLE_CODES.SYSTEM_ADMIN],
  '/main/storagedetails': [ROLE_CODES.SYSTEM_ADMIN],
  '/main/contractdetails': [ROLE_CODES.SYSTEM_ADMIN],
  '/main/userdetails': [ROLE_CODES.SYSTEM_ADMIN],
  '/main/departmentdetails': [ROLE_CODES.SYSTEM_ADMIN],
  // [I-7] 通讯录管理（用户录入/批量导入/部门批量导入）：仅系统管理员
  '/main/departmentmanagement': [ROLE_CODES.SYSTEM_ADMIN],
  // [M-32] 死条目 '/main/system' 已删除：全仓无此前缀路由（Dept* 子树实挂
  // /main/departmentmanagement），保留会让「前缀命中=已有门槛」判据出现幽灵门槛
  // 报废审批：部门经理及以上
  '/main/damagedassetdetails': [ROLE_CODES.SYSTEM_ADMIN, ROLE_CODES.DEPT_MANAGER],
  '/main/damagedassetbasicdetails': [ROLE_CODES.SYSTEM_ADMIN, ROLE_CODES.DEPT_MANAGER],
  // 未登记资产：BF-251 方案 A——查看/维护开放至资产管理员及以上（对齐后端 §4.5
  // list/retrieve IsAssetAdminOrAbove）；审批动作仍限 dept_manager+（前端按钮级
  // canHandleUnregistered 门控，路由前缀不单独承载审批语义）。
  '/main/unregisteredassetdetails': [
    ROLE_CODES.SYSTEM_ADMIN,
    ROLE_CODES.DEPT_MANAGER,
    ROLE_CODES.ASSET_ADMIN,
  ],
  '/main/unregisteredassetbasicdetails': [
    ROLE_CODES.SYSTEM_ADMIN,
    ROLE_CODES.DEPT_MANAGER,
    ROLE_CODES.ASSET_ADMIN,
  ],
  // 审计日志：审计员或管理员
  '/main/auditlogdetails': [ROLE_CODES.SYSTEM_ADMIN, ROLE_CODES.AUDITOR],
}

// [M-44] 前缀必须落在路径边界：精确相等或后接 '/'。
function isPathWithinPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix + '/')
}

/**
 * 检查用户角色是否允许访问目标路由
 * 超级管理员短路放行（authStore.isSuperuser，cookie 通道来自 profile、bearer 来自 JWT）
 *
 * 优先读取 to.meta.requiredMinRole（静态声明），fallback 到 roleWhitelist 前缀匹配
 *
 * [M-19 仅写 deny] to.meta.write === true 且上述两条显式门槛均未命中 → 拒绝。
 * 读路由维持 allow-by-default（与白名单命中=已有门槛的判据相容，R-3 反向断言不破坏）：
 * 判据不能用「必须有 requiredMinRole」——Damaged/Unregistered Form 系受白名单前缀
 * （4/5 级）保护，补 meta 反而扩权。
 */
function checkRoleAccess(
  targetPath: string,
  userRole: string,
  isSuperuser: boolean,
  requiredMinRole?: string,
  isWrite?: boolean,
): boolean {
  // 超级管理员拥有所有路由的访问权限
  if (isSuperuser) return true

  // 优先使用 meta 声明（适用于含 :code 动态段的路由）
  // [BF-228/6-2] 走 roleMeetsMinRole 单源（与菜单通道 usePermission.hasMinRole 统一）；
  // isSuperuser 已在本函数入口短路，传参为与单源函数契约一致的防御性传递。
  if (requiredMinRole) {
    return roleMeetsMinRole(userRole, isSuperuser, requiredMinRole)
  }

  // fallback: 静态路径前缀匹配（适用于系统配置等无动态段的路由）
  const sortedPrefixes = Object.keys(roleWhitelist).sort((a, b) => b.length - a.length)
  for (const prefix of sortedPrefixes) {
    if (isPathWithinPrefix(targetPath, prefix)) {
      return roleWhitelist[prefix].includes(userRole)
    }
  }

  // [M-19] 写语义路由兜底 deny：白名单前缀未命中（上循环 return 已终止）且无 meta 门槛
  if (isWrite) return false

  return true // 未列出的读路由默认放行
}

/**
 * [M-19] 判定路由是否已有显式写门槛：自身 requiredMinRole 或 roleWhitelist 前缀命中。
 * 供 guards-write-deny.spec.ts 的「write 路由完整性不变量」使用（漏标门槛 → CI 红），
 * 与 checkRoleAccess 同源读取 roleWhitelist（DR-1）。
 */
export function hasExplicitWriteGate(targetPath: string, requiredMinRole?: string): boolean {
  if (requiredMinRole) return true
  return Object.keys(roleWhitelist).some((prefix) => isPathWithinPrefix(targetPath, prefix))
}

// 应用状态初始化标志（仅在首次路由守卫执行时初始化一次）
let appInitialized = false

/**
 * [M-29] access token 过期判定：仅当可解析出数值 exp 且已到期时返回 true。
 * 无 exp 声明 / 非 JWT（不可解析）按未过期保守放行——交由请求层 401 刷新链兜底，
 * 避免误踢仍持有效 refresh 的会话（cookie 长开页面、bearer 恢复旧 access 场景）。
 */
function isAccessExpired(token: string | null): boolean {
  const exp = decodeJWTPayload(token)?.exp
  if (typeof exp !== 'number') return false
  return exp * 1000 <= Date.now()
}

// 设置路由守卫
export const setupAuthGuard = (router: Router) => {
  // ===== P1-4 复杂度收敛：beforeEach 按阶段下沉（语义逐行等价）=====

  /** 不需要认证的页面直接放行（requiresAuth: false 或白名单） */
  const shouldBypassAuth = (to: RouteLocationNormalized): boolean =>
    to.meta.requiresAuth === false || whiteList.includes(to.path)

  /** 未登录分支：非 /login 提示并重定向，/login 直接放行 */
  const handleUnauthenticated = (to: RouteLocationNormalized): string | true => {
    if (to.path !== '/login') {
      ElMessage.warning('请先登录')
      return '/login'
    }
    return true
  }

  /**
   * 已登录分支：确保用户信息与权限已加载，再做 RBAC 检查
   *
   * [P1/A-2] 失败分级（红线1：登出唯一出口 auth.ts::handleAuthFailure，本函数
   * 不再自行 silentLogout）：
   *   - 瞬时（网络/429/5xx）：保留会话，存 pendingRetryRoute 后取消导航（false），
   *     App.vue 横幅兜底重试；
   *   - 终态：handleAuthFailure 已登出，回落 /login。
   */
  const handleAuthenticated = async (
    to: RouteLocationNormalized,
  ): Promise<string | true | false> => {
    const authStore = useAuthStore()
    try {
      if (!authStore.authInfo) {
        await authStore.getAuthInfo()
      }
      if (!authStore.permissionsLoaded) {
        await authStore.loadMyPermissions()
      }
      if (
        !checkRoleAccess(
          to.path,
          authStore.userRole,
          authStore.isSuperuser,
          to.meta.requiredMinRole as string,
          to.meta.write === true,
        )
      ) {
        ElMessage.error('您没有权限访问该页面')
        return '/main'
      }
      return true
    } catch (error) {
      const transient = authStore.handleAuthFailure(error, '路由守卫认证失败')
      if (transient) {
        authStore.pendingRetryRoute = to.fullPath
        authStore.authInitTransient = true
        return false // 取消导航：停留当前页/首屏由横幅兜底
      }
      ElMessage.error('登录已过期，请重新登录')
      return '/login' // 终态：handleAuthFailure 已登出，不重复
    }
  }

  /**
   * [M-29] access 过期时先经单飞刷新续期（refreshAccessToken 与请求层 401 刷新链
   * 同源、并发安全，DR-1），避免带病放行后首个请求才 401。
   * [P1/A-2] 失败分级（红线1：不再自行 silentLogout，登出唯一出口 handleAuthFailure）：
   * @returns true = 可继续已登录流程；'transient' = 瞬时故障（保留会话，取消导航+横幅）；
   *          false = 会话真失效（终态，已登出）
   */
  const ensureFreshAccess = async (): Promise<boolean | 'transient'> => {
    const authStore = useAuthStore()
    if (!isAccessExpired(authStore.access_token)) return true
    try {
      authStore.access_token = await refreshAccessToken(detectAuthChannel())
      return true
    } catch (error) {
      const transient = authStore.handleAuthFailure(error, 'Token 过期刷新失败')
      return transient ? 'transient' : false
    }
  }

  // 全局前置守卫
  router.beforeEach(async (to, _from) => {
    const authStore = useAuthStore()
    const appStore = useAppStore()

    // 仅首次执行时初始化应用状态（从 localStorage 恢复侧边栏、主题等设置）
    if (!appInitialized) {
      appStore.initAppState()
      appInitialized = true
    }

    // 设置页面加载状态
    appStore.setLoading(true)

    try {
      // 初始化用户状态（通道感知）：
      //   bearer 通道从加密 localStorage 恢复
      //   cookie 通道经 refresh 端点验证会话并获取 access，再拉 profile
      // [P1/A-2] initAuthState 瞬时重抛（原错误对象引用）由此最外层 catch 统一接住：
      //   瞬时 → 存 pendingRetryRoute + 横幅 + 取消导航；终态 → 已登出，回落 /login
      if (!authStore.authInitialized) {
        await authStore.initAuthState()
      }

      // 已登录用户访问 /login 时重定向到主页（必须在白名单检查之前）
      if (authStore.isLoggedIn && to.path === '/login') {
        return '/main'
      }

      if (shouldBypassAuth(to)) {
        return true
      }

      if (authStore.isLoggedIn) {
        if (authStore.access_token) {
          const freshness = await ensureFreshAccess()
          if (freshness === 'transient') {
            authStore.pendingRetryRoute = to.fullPath
            authStore.authInitTransient = true
            return false // 取消导航：保留会话，横幅兜底重试
          }
          if (!freshness) return handleUnauthenticated(to) // 终态已登出 → /login
        }
        const result = await handleAuthenticated(to)
        if (result === false) return false // 瞬时已存 pendingRetryRoute，取消导航
        return result
      }
      return handleUnauthenticated(to)
    } catch (error) {
      // [P1/A-2] 红线1：唯一决策出口 handleAuthFailure——guards 三处边界一律只调它
      // 取布尔返回值，不自行判瞬时/非瞬时、不自行登出。瞬时（无 response 的 AxiosError，
      // 经 initAuthState/verifyCookieSession 重抛冒泡至此）→ 保留会话，存目标路由 + 横幅
      // + 取消导航（首屏 F5 场景由 App.vue 横幅兜底，非白屏）；终态 → handleAuthFailure
      // 已登出（WeakSet 同引用去重：内层已判定过的错误此处幂等，不重复登出/日志），回落 /login。
      const transient = authStore.handleAuthFailure(error, '路由守卫错误')
      if (transient) {
        authStore.pendingRetryRoute = to.fullPath
        authStore.authInitTransient = true
        return false
      }
      return '/login'
    }
  })

  // 全局后置钩子
  router.afterEach((to) => {
    const appStore = useAppStore()

    // 设置页面标题
    if (to.meta?.title) {
      appStore.setPageTitle(to.meta.title as string)
    }

    // 设置面包屑导航
    const breadcrumbs = generateBreadcrumbs(to)
    appStore.setBreadcrumbs(breadcrumbs)

    // 关闭页面加载状态
    appStore.setLoading(false)

    // 分组页会话失效裁决（BF-078 需求3）：落点仍在 /main/assetdetails 子树内
    // （form/detail 等兄弟记录也在该前缀下）→ 保留恢复旗，返回 /grouped 时水合；
    // 出子树 → 快照整体作废，避免后续全新进入分组页时恢复陈旧状态。
    const session = useGroupedAssetSession()
    if (session.pendingRestore && !to.path.startsWith('/main/assetdetails')) {
      session.clear()
    }
  })
}

// 生成面包屑导航
/**
 * 根据当前路由生成面包屑导航
 * @param route - 当前路由对象（标准化后的路由位置）
 * @returns 面包屑数组，每个元素包含名称和路径
 */
const generateBreadcrumbs = (route: RouteLocationNormalized) => {
  const breadcrumbs: Array<{ name: string; path: string }> = [{ name: '首页', path: '/main' }]

  // 直接从 route.matched 派生（单一事实源，DR-1）：
  // vue-router 在 addRoute 时已把相对子路径归一化为绝对路径（dist addRoute L1167-1172），
  // record.path 可直接作为面包屑链接。
  // - 跳过 /main：已由固定"首页"项覆盖（Dashboard 空路径子路由归一化后也是 /main）
  // - 跳过含 : 的动态参数级（如 /main/assetdetails/:asset_code?）：保持旧行为，参数级不入面包屑
  // - meta.title 缺失则跳过该级（当前全表仅 /main 无 title，已被上述跳过覆盖）
  for (const record of route.matched ?? []) {
    if (record.path === '/main' || record.path.includes(':')) continue
    const title = record.meta.title as string | undefined
    if (!title) continue
    breadcrumbs.push({ name: title, path: record.path })
  }

  return breadcrumbs
}

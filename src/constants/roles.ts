// 新建文件
export const ROLE_HIERARCHY: Record<string, number> = {
  system_admin: 5,
  dept_manager: 4,
  asset_admin: 3,
  auditor: 2,
  regular_user: 1,
}

export const ROLE_NAMES = Object.keys(ROLE_HIERARCHY)

export const ROLE_CODES = {
  SYSTEM_ADMIN: 'system_admin',
  DEPT_MANAGER: 'dept_manager',
  ASSET_ADMIN: 'asset_admin',
  AUDITOR: 'auditor',
  REGULAR_USER: 'regular_user',
} as const

export const DEFAULT_ROLE = ROLE_CODES.REGULAR_USER

/**
 * 角色门槛判定单源（BF-228/6-2，P4-10 抽共享函数；BF-225 边界③闭合）。
 *
 * 菜单通道（usePermission.hasMinRole）与路由通道（guards.checkRoleAccess）
 * 原各自内联「ROLE_HIERARCHY[user] >= ROLE_HIERARCHY[min]」判定（DR-2 双通道），
 * 统一收编至本函数。
 *
 * 语义等价声明：超管短路为新增显式语义——与 usePermission 旧 roleLevel=
 * system_admin(5) 间接放行、guards isSuperuser 直接 return true 结果逐位等价
 * （布尔契约不变，既有 RBAC spec 无需改）。
 *
 * @param userRole 当前用户角色码（未知角色兜底 0）
 * @param isSuperuser 超管标志（true → 无条件放行）
 * @param minRole 最低要求角色码（必填；未知门槛兜底 0）
 */
export function roleMeetsMinRole(userRole: string, isSuperuser: boolean, minRole: string): boolean {
  if (isSuperuser) return true
  return (ROLE_HIERARCHY[userRole] ?? 0) >= (ROLE_HIERARCHY[minRole] ?? 0)
}

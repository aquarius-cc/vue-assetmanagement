/**
 * [BF-228/6-2] 角色门槛一致性锚（P4-10 抽共享函数，BF-225 边界③闭合）
 *
 * 菜单通道（usePermission.hasMinRole）与路由通道（guards.checkRoleAccess）
 * 原各自内联「角色层级 >= 门槛」判定（DR-2 双通道实现）；本批抽取
 * roleMeetsMinRole 单源（constants/roles.ts），本 spec 锁定：
 *   1. 函数语义矩阵：角色 × minRole 全组合、超管短路、未知角色/门槛兜底 0
 *   2. 源码锁：两消费点必须走 roleMeetsMinRole，禁止内联层级比较回潮
 *      （绿色不变量，非红绿题——接线前 toMatch 断言即红）
 *
 * 语义等价声明（⑥）：超管短路为新增显式语义，与 usePermission 旧
 * roleLevel=system_admin(5) 间接放行、guards isSuperuser 直接 return true
 * 结果逐位等价（布尔契约不变，三守卫点/既有 RBAC spec 无需改）。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { roleMeetsMinRole, ROLE_HIERARCHY, ROLE_CODES } from '../roles'

describe('roleMeetsMinRole（BF-228/6-2 单源）', () => {
  it('超管短路：任意角色/门槛均 true（新增显式语义，等价旧间接放行）', () => {
    expect(roleMeetsMinRole('regular_user', true, 'system_admin')).toBe(true)
    expect(roleMeetsMinRole('regular_user', true, 'unknown_role')).toBe(true)
    expect(roleMeetsMinRole('', true, 'asset_admin')).toBe(true)
  })

  it('角色 × minRole 矩阵：同级/更高级 → true，更低级 → false', () => {
    const roles = Object.keys(ROLE_HIERARCHY)
    for (const userRole of roles) {
      for (const minRole of roles) {
        const expected = ROLE_HIERARCHY[userRole] >= ROLE_HIERARCHY[minRole]
        expect(roleMeetsMinRole(userRole, false, minRole)).toBe(expected)
      }
    }
  })

  it('关键边界对：5 级角色放行全部门槛 / 1 级角色仅放行 regular_user 及以下', () => {
    expect(roleMeetsMinRole(ROLE_CODES.SYSTEM_ADMIN, false, ROLE_CODES.REGULAR_USER)).toBe(true)
    expect(roleMeetsMinRole(ROLE_CODES.REGULAR_USER, false, ROLE_CODES.AUDITOR)).toBe(false)
    expect(roleMeetsMinRole(ROLE_CODES.AUDITOR, false, ROLE_CODES.ASSET_ADMIN)).toBe(false)
    expect(roleMeetsMinRole(ROLE_CODES.ASSET_ADMIN, false, ROLE_CODES.DEPT_MANAGER)).toBe(false)
    expect(roleMeetsMinRole(ROLE_CODES.DEPT_MANAGER, false, ROLE_CODES.SYSTEM_ADMIN)).toBe(false)
  })

  it('未知角色/未知 minRole 兜底 0：0 >= 0 → true，0 >= 1 → false', () => {
    expect(roleMeetsMinRole('unknown_role', false, 'unknown_role')).toBe(true)
    expect(roleMeetsMinRole('unknown_role', false, ROLE_CODES.REGULAR_USER)).toBe(false)
    expect(roleMeetsMinRole(ROLE_CODES.REGULAR_USER, false, 'unknown_role')).toBe(true)
  })
})

describe('BF-228/6-2 源码锁（菜单/路由双通道单源不变量）', () => {
  it('usePermission.hasMinRole 走 roleMeetsMinRole，禁内联层级比较回潮', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/composables/usePermission.ts'), 'utf8')
    // 旧内联形态（hasMinRole 原实现 `roleLevel.value >= (ROLE_HIERARCHY[minRole] ?? 0)`）不得回潮；
    // minRole 参数精确锚定——:44/:51/:54 的点号访问与无比较前缀形态天然不命中
    expect(src).not.toMatch(/roleLevel\.value\s*>=\s*\(\s*ROLE_HIERARCHY\[minRole\]/)
    expect(src).toMatch(/roleMeetsMinRole\(/)
  })

  it('guards.checkRoleAccess 走 roleMeetsMinRole，禁 ROLE_HIERARCHY 双内联回潮', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/router/guards.ts'), 'utf8')
    // 旧实现 userLevel/requiredLevel 两行内联（ROLE_HIERARCHY[userRole] / [requiredMinRole]）不得回潮
    expect(src).not.toMatch(/ROLE_HIERARCHY\[(userRole|requiredMinRole)\]/)
    expect(src).toMatch(/roleMeetsMinRole\(/)
    // roleWhitelist 精确集仍消费 ROLE_CODES（红线：精确角色集不得被层级比较取代）
    expect(src).toMatch(/ROLE_CODES/)
  })
})

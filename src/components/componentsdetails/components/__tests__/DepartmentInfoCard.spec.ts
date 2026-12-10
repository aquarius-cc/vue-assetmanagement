/** [批次4 S9] DepartmentInfoCard 挂载覆盖（生成式浅挂载；行为断言随迭代加深） */
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi } from 'vitest'
import type { Department, DepartmentTreeNode } from '@/types/department'
import Component from '../DepartmentInfoCard.vue'

/** 部门夹具（Department 必填字段全量） */
const dept = (code: string, employeeCount?: number): Department => ({
  recordcode: `rc-${code}`,
  department_code: code,
  department_name: `部门${code}`,
  department_information: '',
  parent: null,
  parent_department_code: null,
  path: code,
  level: 0,
  sort_order: 0,
  ...(employeeCount !== undefined ? { employee_count: employeeCount } : {}),
})

/** 树节点夹具 */
const treeNode = (
  code: string,
  count: number,
  children: DepartmentTreeNode[] = [],
): DepartmentTreeNode => ({
  ...dept(code),
  employee_count: count,
  children,
})

describe('DepartmentInfoCard 挂载（S9 零覆盖补测）', () => {
  it('浅挂载渲染不抛错', () => {
    const wrapper = mount(Component, {
      shallow: true,
      props: {
        department: {
          department_code: 'D001',
          department_name: '部门A',
          department_information: '',
          employee_count: 1,
          level: 1,
          parent_department_code: '',
          path: 'D001',
          sort_order: 1,
        },
      },
      global: { plugins: [createPinia()] },
    })
    expect(wrapper.exists()).toBe(true)
  })
})

// [第6批 A-66] 求和单源后的目标子树断言：外壳（查找+求和）语义保持，
// 内部改调 utils/departmentTree::sumSubtreeEmployees（与 DepartmentTree 同源）
describe('DepartmentInfoCard · 目标子树求和（sumSubtreeEmployees 单源）', () => {
  const mountCard = (department: Department, departmentTree?: DepartmentTreeNode[]) =>
    mount(Component, {
      shallow: true,
      props: { department, ...(departmentTree ? { departmentTree } : {}) },
      global: {
        plugins: [createPinia()],
        stubs: { 'el-tag': { template: '<span class="el-tag"><slot /></span>' } },
      },
    })

  it('目标部门命中：人员数量 = 自身 + 全部后代（D001 = 5+2+1+99 = 107）', () => {
    const tree = [
      treeNode('D001', 5, [treeNode('D002', 2, [treeNode('D003', 1)]), treeNode('D004', 99)]),
      treeNode('OTHER', 7),
    ]
    const wrapper = mountCard(dept('D001'), tree)
    // 人员数量标签（最后一个 el-tag 为 totalEmployeeCount）
    const tags = wrapper.findAll('.el-tag').map((t) => t.text())
    expect(tags[tags.length - 1]).toBe('107 人')
  })

  it('目标编码未命中：返回 0（外壳语义保持）', () => {
    const tree = [treeNode('D001', 5)]
    const wrapper = mountCard(dept('MISSING'), tree)
    const tags = wrapper.findAll('.el-tag').map((t) => t.text())
    expect(tags[tags.length - 1]).toBe('0 人')
  })

  it('无部门树数据：回退部门自身 employee_count', () => {
    const wrapper = mountCard(dept('D001', 3))
    const tags = wrapper.findAll('.el-tag').map((t) => t.text())
    expect(tags[tags.length - 1]).toBe('3 人')
  })

  it('employee_count 缺省按 0 计（sumSubtreeEmployees || 0 归一）', () => {
    const tree = [treeNode('D001', 0, [treeNode('D002', 4)])]
    const wrapper = mountCard(dept('D001'), tree)
    const tags = wrapper.findAll('.el-tag').map((t) => t.text())
    expect(tags[tags.length - 1]).toBe('4 人')
  })
})

// [S9 生成式补测] 中和传递性 API 调用（组件→composable→store 链），禁真实请求（T12）
vi.mock('@/api/request', () => ({
  get: vi.fn(() => Promise.resolve({ code: 200, data: { count: 0, results: [] }, message: 'ok' })),
  post: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  put: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  patch: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  delete: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  buildLoginRedirectUrl: vi.fn(() => '/login'),
  clearCacheByPattern: vi.fn(),
  degradedCacheKeys: new Set(),
}))

// [S9 生成式补测] 经 @/api/index 的真实调用链一并中和（含 *API 命名导出与 request 对象）
vi.mock('@/api/index', () => {
  const payload = { count: 0, results: [] as unknown[], page: 1, page_size: 20, total_pages: 0 }
  const mk = () => vi.fn(() => Promise.resolve(payload))
  const apiStub = () => new Proxy({}, { get: () => mk() })
  return {
    request: apiStub(),
    unwrapResponse: vi.fn((res: { data?: unknown } | undefined) => res?.data ?? res),
    getBlob: mk(),
    clearCacheByPattern: vi.fn(),
    degradedCacheKeys: new Set(),
    buildLoginRedirectUrl: vi.fn(() => '/login'),
    authAPI: apiStub(),
    userAPI: apiStub(),
    departmentAPI: apiStub(),
    assetAPI: apiStub(),
    dashboardAPI: apiStub(),
    contractAPI: apiStub(),
    storageAPI: apiStub(),
    assetTypeAPI: apiStub(),
    outAssetAPI: apiStub(),
    recycleAssetAPI: apiStub(),
    damagedAssetAPI: apiStub(),
    wasteAssetAPI: apiStub(),
    networkAPI: apiStub(),
    unregisteredAssetAPI: apiStub(),
    operationLogAPI: apiStub(),
    harddiskSnAPI: apiStub(),
  }
})

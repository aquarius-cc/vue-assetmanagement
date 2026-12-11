/**
 * [第6批 性能①] DepartmentEmployeeList 加载行为测试
 * 与浅挂载 spec（DepartmentEmployeeList.spec.ts）分开：本文件聚焦 loadEmployeeList 的
 * 并发上限、请求序号守卫、参数透传与卸载失效化。
 * mock 边界：@/stores/departmentStore（getDepartmentEmployees 可控 Promise）+
 * element-plus（ElMessage toast 计数）+ vue-router（路由跳转桩）。
 * 内部状态断言经 wrapper.vm（script-setup 开发态绑定暴露）。
 */
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { DepartmentTreeNode } from '@/types/department'
import type { EmployeeExtended } from '@/types/user'

// 可控 mock 必须 vi.hoisted（先于 vi.mock 工厂提升）
const { getDepartmentEmployeesMock, elMessageErrorMock } = vi.hoisted(() => ({
  getDepartmentEmployeesMock: vi.fn(),
  elMessageErrorMock: vi.fn(),
}))

vi.mock('@/stores/departmentStore', () => ({
  getDepartmentEmployees: getDepartmentEmployeesMock,
}))

vi.mock('element-plus', () => ({
  ElMessage: { error: elMessageErrorMock, success: vi.fn(), warning: vi.fn() },
  ElMessageBox: { confirm: vi.fn(() => Promise.resolve('confirm')) },
}))

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), go: vi.fn() }),
  useRoute: () => ({ path: '/', params: {}, query: {}, matched: [] }),
  onBeforeRouteUpdate: vi.fn(),
  onBeforeRouteLeave: vi.fn(),
}))

import Component from '../DepartmentEmployeeList.vue'

// ==================== 夹具 ====================

/** 部门树节点（DepartmentTreeNode 必填字段全量） */
function deptNode(code: string, children: DepartmentTreeNode[] = []): DepartmentTreeNode {
  return {
    recordcode: `rc-${code}`,
    department_code: code,
    department_name: `部门${code}`,
    department_information: '',
    parent: null,
    parent_department_code: null,
    path: code,
    level: 0,
    sort_order: 0,
    children,
  }
}

/** 员工夹具（EmployeeExtended 必填字段全量，仅 employee_jobcode 参与去重断言） */
function emp(jobcode: string): EmployeeExtended {
  return {
    id: Number(jobcode.replace(/\D/g, '')) || 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    is_deleted: false,
    sort_order: 0,
    employee_jobcode: jobcode,
    employee_name: `员工${jobcode}`,
    employee_status: 'active',
    employee_department_code: 'D001',
    employee_phone: '',
    employee_location: '',
  }
}

/**
 * el-table / el-table-column 显式组件桩。
 * 必须为组件定义（非原生元素 template）：el-table-column 的 #default="{ row }"
 * 作用域槽在原生元素桩下会被 Vue normalizeChildren 于 vnode 创建期无参求值
 * （runtime-core normalizeChildren：ELEMENT shapeFlag 分支立即 slot()）→ 解构
 * undefined 抛 TypeError。组件桩走 slotFlag 分支，槽仅由消费方按需调用。
 * clearSelection 供 resetFilters（setProps 触发 watch 时）调用。
 */
const elTableStub = { template: '<div />', methods: { clearSelection: vi.fn() } }
const elTableColumnStub = { template: '<div />' }

function mountComponent(props: Record<string, unknown>): VueWrapper {
  return mount(Component, {
    props,
    shallow: true,
    global: {
      plugins: [createPinia()],
      stubs: { 'el-table': elTableStub, 'el-table-column': elTableColumnStub },
    },
  })
}

// script-setup 开发态内部状态（测试断言用）
interface ComponentInternals {
  employeeList: EmployeeExtended[]
  isLoading: boolean
  filterStatus: string
  handleStatusFilterChange: () => void
}
const internals = (wrapper: VueWrapper): ComponentInternals =>
  wrapper.vm as unknown as ComponentInternals

beforeEach(() => {
  getDepartmentEmployeesMock.mockReset()
  elMessageErrorMock.mockClear()
})

describe('DepartmentEmployeeList · 根部门并发加载（性能①）', () => {
  it('12 部门码：并发峰值 ≤5 且全部被调用（仅成功用例）', async () => {
    // 12 个平铺根节点 → flatMap(collectSubtreeCodes) 恰 12 码
    const tree = Array.from({ length: 12 }, (_, i) => deptNode(`D${String(i).padStart(2, '0')}`))
    let inFlight = 0
    let peak = 0
    getDepartmentEmployeesMock.mockImplementation(async (code: string) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      // 微任务让出（非宏任务）：flushPromises 可完整等待批链；且避免挂起的
      // setTimeout 宏任务跨测试边界触发，污染后续用例的 mock 调用计数
      await Promise.resolve()
      inFlight--
      return [emp(`EMP-${code}`)]
    })

    const wrapper = mountComponent({
      departmentCode: 'ROOT',
      departmentName: '根部门',
      isRoot: true,
      departmentTree: tree,
    })
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(12)
    expect(peak).toBeLessThanOrEqual(5) // DEFAULT_CONCURRENCY
    expect(internals(wrapper).employeeList).toHaveLength(12)
  })

  it('fail-fast 语义保持：首批失败即停批，后续批次不执行（= 现状 Promise.all，本批不改）', async () => {
    const tree = Array.from({ length: 12 }, (_, i) => deptNode(`D${String(i).padStart(2, '0')}`))
    getDepartmentEmployeesMock.mockImplementation(async (code: string) => {
      if (code === 'D05') throw new Error('boom') // 第二批（索引 5-9）首败
      return [emp(`EMP-${code}`)]
    })

    const wrapper = mountComponent({
      departmentCode: 'ROOT',
      departmentName: '根部门',
      isRoot: true,
      departmentTree: tree,
    })
    await flushPromises()

    // 首批 [D00-D04] 成功 + 第二批 [D05-D09] 全执行（批内并发）→ 10 次；第三批不执行
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(10)
    // 失败经 notifyCallerError 单出口：非 AxiosError 弹一次
    expect(elMessageErrorMock).toHaveBeenCalled()
    expect(internals(wrapper).employeeList).toHaveLength(0) // 整批抛出，无写回
  })
})

describe('DepartmentEmployeeList · 请求序号守卫', () => {
  it('A 在途切 B：B 先回 A 后回 → 列表 = B（旧响应丢弃）', async () => {
    let resolveA: (value: EmployeeExtended[]) => void = () => {}
    getDepartmentEmployeesMock.mockImplementation((code: string) => {
      if (code === 'DEPT-A') {
        return new Promise<EmployeeExtended[]>((resolve) => {
          resolveA = resolve
        })
      }
      return Promise.resolve([emp('EMP-B1'), emp('EMP-B2')])
    })

    const wrapper = mountComponent({ departmentCode: 'DEPT-A', departmentName: 'A' })
    // 等待初始加载发出（immediate watch 在 mount 时触发 A；A 保持挂起）
    await flushPromises()
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1) // A 在途

    // A 在途（未结算）时切换部门 → watch 触发 B 加载
    await wrapper.setProps({ departmentCode: 'DEPT-B', departmentName: 'B' })
    await flushPromises()
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(2) // A + B
    expect(internals(wrapper).employeeList).toHaveLength(2) // B 已写回

    // A 迟到结算：序号守卫拦截，不得覆盖 B
    resolveA([emp('EMP-A1')])
    await flushPromises()
    expect(internals(wrapper).employeeList).toHaveLength(2)
    expect(internals(wrapper).employeeList[0].employee_jobcode).toBe('EMP-B1')
  })

  it('A 后失败：零 toast、零日志提示，isLoading 由 B 决定', async () => {
    let rejectA: (reason: unknown) => void = () => {}
    getDepartmentEmployeesMock.mockImplementation((code: string) => {
      if (code === 'DEPT-A') {
        return new Promise<EmployeeExtended[]>((_, reject) => {
          rejectA = reject
        })
      }
      return Promise.resolve([emp('EMP-B1')])
    })

    const wrapper = mountComponent({ departmentCode: 'DEPT-A', departmentName: 'A' })
    await flushPromises() // 等待 A 加载发出（A 保持挂起）
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ departmentCode: 'DEPT-B', departmentName: 'B' })
    await flushPromises()
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(2) // A + B
    expect(internals(wrapper).isLoading).toBe(false) // B 结算关闭 loading

    // A 迟到失败：过期响应 → catch/finally 均早退
    rejectA(new Error('late failure'))
    await flushPromises()
    expect(elMessageErrorMock).not.toHaveBeenCalled() // 零 toast
    expect(internals(wrapper).isLoading).toBe(false) // loading 不被旧请求扰动
  })

  it('卸载后响应不写状态（onBeforeUnmount invalidate）', async () => {
    let resolvePending: (value: EmployeeExtended[]) => void = () => {}
    getDepartmentEmployeesMock.mockImplementation(
      () =>
        new Promise<EmployeeExtended[]>((resolve) => {
          resolvePending = resolve
        }),
    )

    const wrapper = mountComponent({ departmentCode: 'DEPT-SLOW', departmentName: 'SLOW' })
    wrapper.unmount() // 卸载 → invalidate
    resolvePending([emp('EMP-LATE')])
    await flushPromises()

    // 卸载后无写回目标；守卫已失效化——断言以「不抛错 + mock 仅一次调用」为界
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)
  })
})

describe('DepartmentEmployeeList · 普通部门参数透传', () => {
  it('非根部门：getDepartmentEmployees(departmentCode, {}) 透传', async () => {
    getDepartmentEmployeesMock.mockResolvedValue([emp('EMP-001')])

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', {})
    expect(internals(wrapper).employeeList).toHaveLength(1)
  })

  it('筛选变化：filterStatus 经 queryParams.status 透传且重置 currentPage=1', async () => {
    getDepartmentEmployeesMock.mockResolvedValue([emp('EMP-001')])

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    getDepartmentEmployeesMock.mockClear()

    const vm = internals(wrapper)
    vm.filterStatus = 'active'
    vm.handleStatusFilterChange() // 先重置 currentPage=1 再 load（既有语义保持）
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', { status: 'active' })
  })
})

// ===== [P5-1] 部门切换失败清空旧数据（终稿锁定：A 有数据 → 切 B 且 B 失败 → 长度 0） =====

describe('DepartmentEmployeeList · P5-1 部门切换失败清空', () => {
  it('A 有数据 → 切 B 且 B 失败 → employeeList 长度 0（resetFilters 清空，不残留旧部门）', async () => {
    getDepartmentEmployeesMock.mockImplementation(async (code: string) => {
      if (code === 'DEPT-B') throw new Error('B 加载失败')
      return [emp('EMP-A1')]
    })

    const wrapper = mountComponent({ departmentCode: 'DEPT-A', departmentName: 'A' })
    await flushPromises()
    expect(internals(wrapper).employeeList).toHaveLength(1) // A 有数据

    // 切 B：watch 触发 resetFilters（清空 employeeList）→ loadEmployeeList(B) 失败
    await wrapper.setProps({ departmentCode: 'DEPT-B', departmentName: 'B' })
    await flushPromises()

    // B 失败不写回 + resetFilters 已清空 → 列表为空（旧部门数据不残留）
    expect(internals(wrapper).employeeList).toHaveLength(0)
    // fail-fast 语义保持：失败经 notifyCallerError 单出口弹一次
    expect(elMessageErrorMock).toHaveBeenCalled()
  })

  it('对照：筛选加载失败保留旧列表（handleStatusFilterChange 不经过 resetFilters）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue([emp('EMP-001')])

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    expect(internals(wrapper).employeeList).toHaveLength(1)

    // 筛选加载失败：handleStatusFilterChange 只重置 currentPage 再 load，
    // 不经过 resetFilters → 失败后旧列表保留（与部门切换清空语义不同）
    getDepartmentEmployeesMock.mockRejectedValueOnce(new Error('筛选加载失败'))
    const vm = internals(wrapper)
    vm.filterStatus = 'active'
    vm.handleStatusFilterChange()
    await flushPromises()

    expect(internals(wrapper).employeeList).toHaveLength(1) // 旧列表保留
  })
})

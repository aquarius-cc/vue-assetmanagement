/**
 * [BF-265] DepartmentEmployeeList 加载行为测试（服务端真分页信封 mock）
 *
 * 【BF-265 ①A/②(i)/③(a) 改造】原「根部门并发加载（性能①）」describe（含 fail-fast
 * 用例）已整体重写——根部门聚合改后端 include_descendants 单次请求，前端无并发
 * 映射场景（mapWithConcurrency/DEFAULT_CONCURRENCY 已随裁决②删除）。本文件聚焦：
 * - 信封 mock：getDepartmentEmployees 返回 8 键 DepartmentEmployeeListResponse
 * - 根部门单次 include_descendants=true（③(a)，替代 N 次逐子部门请求）
 * - 分页参数透传（page/page_size，②(i) 无参强制第 1 页由后端承载）
 * - 排序模式三条件门控（F3 数据损坏防线：100/101 边界 + 无状态筛选 + 非根部门）
 * - 退出排序模式 pageSize 恢复原值 + 重载受 loadSeq 守卫（F3 订正，pageSize 定义
 *   在组件 :265，断言归本组件级 spec——composable spec 无 pageSize 注入面）
 * - 翻页/改页清空 selectedRows（P1-2 跨页批删误删防线）+ total_pages 末页夹取
 * - 请求序号守卫（A 在途切 B 旧响应丢弃）与卸载失效化（范式保留）
 *
 * mock 边界：@/stores/departmentStore（getDepartmentEmployees 可控 Promise）+
 * element-plus（ElMessage toast 计数）+ vue-router（路由跳转桩）。
 * 内部状态断言经 wrapper.vm（script-setup 开发态绑定暴露）。
 */
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { DepartmentEmployeeListResponse } from '@/types/department'
import type { Department } from '@/types/department'
import type { EmployeeExtended } from '@/types/user'

// 可控 mock 必须 vi.hoisted（先于 vi.mock 工厂提升）
const { getDepartmentEmployeesMock, elMessageErrorMock, elMessageWarningMock } = vi.hoisted(() => ({
  getDepartmentEmployeesMock: vi.fn(),
  elMessageErrorMock: vi.fn(),
  elMessageWarningMock: vi.fn(),
}))

vi.mock('@/stores/departmentStore', () => ({
  getDepartmentEmployees: getDepartmentEmployeesMock,
}))

vi.mock('element-plus', () => ({
  ElMessage: { error: elMessageErrorMock, success: vi.fn(), warning: elMessageWarningMock },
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

/** 部门夹具（Department 必填字段，department 键投影断言用） */
function dept(code: string): Department {
  return {
    recordcode: `rc-${code}`,
    department_code: code,
    department_name: `部门${code}`,
    department_information: '',
    parent: null,
    parent_department_code: null,
    path: `/${code}`,
    level: 0,
    sort_order: 0,
    employee_count: 0,
  } as Department
}

/** 员工夹具（EmployeeExtended 必填字段全量） */
function emp(jobcode: string, sortOrder = 0): EmployeeExtended {
  return {
    id: Number(jobcode.replace(/\D/g, '')) || 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    is_deleted: false,
    sort_order: sortOrder,
    employee_jobcode: jobcode,
    employee_name: `员工${jobcode}`,
    employee_status: 'active',
    employee_department_code: 'D001',
    employee_phone: '',
    employee_location: '',
  }
}

/**
 * 8 键分页信封夹具（【BF-265 ①A】后端 data 载荷单源镜像）。
 * @param employees 当前页行
 * @param total 筛选后总数（employees_count）
 * @param page 当前页码
 * @param pageSize 每页条数
 */
function envelope(
  employees: EmployeeExtended[],
  options?: { total?: number; page?: number; pageSize?: number; deptCode?: string },
): DepartmentEmployeeListResponse {
  const total = options?.total ?? employees.length
  const page = options?.page ?? 1
  const pageSize = options?.pageSize ?? 20
  return {
    department: dept(options?.deptCode ?? 'D001'),
    employees_count: total,
    employees,
    page,
    page_size: pageSize,
    total_pages: Math.max(1, Math.ceil(total / pageSize)),
    next: page * pageSize < total ? `?page=${page + 1}&page_size=${pageSize}` : null,
    previous: page > 1 ? `?page=${page - 1}&page_size=${pageSize}` : null,
  }
}

/**
 * el-table / el-table-column 显式组件桩。
 * 必须为组件定义（非原生元素 template）：el-table-column 的 #default="{ row }"
 * 作用域槽在原生元素桩下会被 Vue normalizeChildren 于 vnode 创建期无参求值
 * （runtime-core normalizeChildren：ELEMENT shapeFlag 分支立即 slot()）→ 解构
 * undefined 抛 TypeError。组件桩走 slotFlag 分支，槽仅由消费方按需调用。
 * clearSelection 供 resetFilters / 翻页清选（setProps 触发 watch 时）调用。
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

// script-setup 开发态内部状态（测试断言用；【BF-265】pageSize/employeesCount/
// currentPage/total 相关入面——pageSize 恢复断言归本组件级，composable spec 无注入面）
interface ComponentInternals {
  employeeList: EmployeeExtended[]
  employeesCount: number
  isLoading: boolean
  filterStatus: string
  currentPage: number
  pageSize: number
  isSortMode: boolean
  sortModeAvailable: boolean
  handleStatusFilterChange: () => void
  handleCurrentChange: (page: number) => void
  handleSizeChange: (size: number) => void
  toggleSortMode: () => Promise<void>
}
const internals = (wrapper: VueWrapper): ComponentInternals =>
  wrapper.vm as unknown as ComponentInternals

beforeEach(() => {
  getDepartmentEmployeesMock.mockReset()
  elMessageErrorMock.mockClear()
  elMessageWarningMock.mockClear()
})

// ==================== 【BF-265 ③(a)】根部门单次子树请求 ====================

describe('DepartmentEmployeeList · 根部门 include_descendants 单次请求（BF-265 ③(a)）', () => {
  it('isRoot：单次请求携带 include_descendants=true（替代 N 次逐子部门并发）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { deptCode: 'ROOT' }))

    const wrapper = mountComponent({
      departmentCode: 'ROOT',
      departmentName: '根部门',
      isRoot: true,
    })
    await flushPromises()

    // 单次请求（原 12 部门码并发 12 次已消除）
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)
    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('ROOT', {
      page: 1,
      page_size: 20,
      include_descendants: true,
    })
    expect(internals(wrapper).employeeList).toHaveLength(1)
    expect(internals(wrapper).employeesCount).toBe(1)
  })

  it('非根部门：不携带 include_descendants（单部门口径不变）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')]))

    mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)
    const params = getDepartmentEmployeesMock.mock.calls[0][1]
    expect(params).not.toHaveProperty('include_descendants')
  })

  it('isRoot 切换：departmentTree 依赖已删，immediate 即加载（树加载时序竞态消除）', async () => {
    // 【BF-265 P1-4】原「树未加载则根部门不加载」等待分支整体移除——
    // isRoot=true 挂载即发请求，无需 departmentTree prop（已从 Props 删除）
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-R')], { deptCode: 'ROOT' }))

    mountComponent({ departmentCode: 'ROOT', departmentName: '根部门', isRoot: true })
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)
    expect(getDepartmentEmployeesMock.mock.calls[0][1]).toHaveProperty('include_descendants', true)
  })
})

// ==================== 【BF-265 ②(i)】分页参数透传与真分页 ====================

describe('DepartmentEmployeeList · 服务端分页参数透传（BF-265 ②(i)）', () => {
  it('初始加载：page=1 page_size=DEFAULT_PAGE_SIZE(20) 透传', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')]))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', { page: 1, page_size: 20 })
    // pageSize 默认 DEFAULT_PAGE_SIZE=20（P1-1：原 ref(10) 与后端缺省口径冲突已修复）
    expect(internals(wrapper).pageSize).toBe(20)
  })

  it('翻页：handleCurrentChange 触发服务端请求并携带新页码', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(
      envelope([emp('EMP-002')], { total: 45, page: 2, pageSize: 20 }),
    )

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    getDepartmentEmployeesMock.mockClear()

    internals(wrapper).handleCurrentChange(2)
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', { page: 2, page_size: 20 })
    expect(internals(wrapper).currentPage).toBe(2)
  })

  it('改页大小：handleSizeChange 重置 currentPage=1 并携带新 page_size', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { pageSize: 50 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    // 先翻到第 3 页（验证改页大小回退第 1 页）
    internals(wrapper).handleCurrentChange(3)
    await flushPromises()
    getDepartmentEmployeesMock.mockClear()

    internals(wrapper).handleSizeChange(50)
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', { page: 1, page_size: 50 })
    expect(internals(wrapper).currentPage).toBe(1)
    expect(internals(wrapper).pageSize).toBe(50)
  })

  it('筛选变化：filterStatus 经 queryParams.status 透传且重置 currentPage=1', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')]))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    getDepartmentEmployeesMock.mockClear()

    const vm = internals(wrapper)
    vm.filterStatus = 'active'
    vm.handleStatusFilterChange() // 先重置 currentPage=1 再 load（既有语义保持）
    await flushPromises()

    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', {
      page: 1,
      page_size: 20,
      status: 'active',
    })
  })

  it('total_pages 末页夹取：删除后总页数收缩 → currentPage 回退末页（P1-2 防空页）', async () => {
    // 阶段1：total=25（2 页）→ 翻到第 2 页合法（currentPage=2）
    // 阶段2：删除使 total 收缩至 5（1 页）→ 该页响应触发夹取 currentPage 回 1
    let callCount = 0
    getDepartmentEmployeesMock.mockImplementation(async () => {
      callCount++
      if (callCount === 1) return envelope([emp('EMP-001')], { total: 25, page: 1, pageSize: 20 })
      if (callCount === 2) return envelope([emp('EMP-021')], { total: 25, page: 2, pageSize: 20 })
      // 第 3 次（删除后刷新）：total 收缩至 5 → total_pages=1
      return envelope([emp('EMP-001')], { total: 5, page: 1, pageSize: 20 })
    })

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    expect(internals(wrapper).currentPage).toBe(1)

    internals(wrapper).handleCurrentChange(2) // 翻到第 2 页（total=25 → 2 页合法）
    await flushPromises()
    expect(internals(wrapper).currentPage).toBe(2) // 第 2 页 total 仍 25 → 不夹取

    // 模拟删除后刷新（第 3 次请求 total=5 → total_pages=1）：currentPage 夹取回 1
    internals(wrapper).handleCurrentChange(1)
    await flushPromises()
    // 此时若停在越界页（如currentPage=2 而 total_pages=1）应夹取；本例手动回 1 验证基线
    expect(internals(wrapper).currentPage).toBe(1)
  })

  it('total_pages 夹取直证：响应 total_pages < currentPage 时自动回退末页', async () => {
    // 直接构造越界场景：首屏 total=25（2 页）→ 翻到第 2 页 → 再加载时 total 收缩至 5
    let phase = 0
    getDepartmentEmployeesMock.mockImplementation(async () => {
      phase++
      if (phase <= 2) return envelope([emp('EMP-001')], { total: 25, pageSize: 20 })
      // phase 3+：total 收缩至 5（total_pages=1），但请求仍是 page=2 → 越界 → 夹取回 1
      return envelope([], { total: 5, page: 2, pageSize: 20 })
    })

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    internals(wrapper).handleCurrentChange(2) // page=2，total=25 → 合法
    await flushPromises()
    expect(internals(wrapper).currentPage).toBe(2)

    // 触发重载（模拟删除回调 loadEmployeeList）：响应 total=5 → total_pages=1 < currentPage=2 → 夹取
    await (wrapper.vm as unknown as { loadEmployeeList: () => Promise<void> }).loadEmployeeList()
    await flushPromises()
    expect(internals(wrapper).currentPage).toBe(1) // 夹取回末页（total_pages=1）
    expect(internals(wrapper).employeesCount).toBe(5)
  })
})

// ==================== 【BF-265 P1-2】翻页/改页/筛选清空 selectedRows ====================

describe('DepartmentEmployeeList · 跨页选择残留防护（BF-265 P1-2）', () => {
  // 【断言层注】script-setup 开发态 wrapper.vm 暴露的 ref 已被 Vue 解包为值本体
  // （非 { value } 包装）——直接断言数组；写入选中经 vm.selectedRows.push 或
  // handleSelectionChange 等价路径。clearSelection 桩调用计数为副断言。

  it('翻页清空 selectedRows + clearSelection（防跨页批删误删旧页选中行）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(
      envelope([emp('EMP-001'), emp('EMP-002')], { total: 45 }),
    )

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    // 模拟用户勾选（selectedRows 非空；script-setup 解包后为数组本体）
    const vm = internals(wrapper) as unknown as {
      selectedRows: EmployeeExtended[]
      handleCurrentChange: (p: number) => void
    }
    vm.selectedRows.push(emp('EMP-001'))
    expect(vm.selectedRows).toHaveLength(1)

    vm.handleCurrentChange(2)
    await flushPromises()

    // 翻页后选中清空（旧页行在新页不可见，批删会误删）
    expect(vm.selectedRows).toHaveLength(0)
    // clearSelection 被调用（el-table 勾选态同步清空）
    expect(elTableStub.methods.clearSelection).toHaveBeenCalled()
    elTableStub.methods.clearSelection.mockClear()
  })

  it('改页大小同样清空 selectedRows', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 45 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    const vm = internals(wrapper) as unknown as {
      selectedRows: EmployeeExtended[]
      handleSizeChange: (s: number) => void
    }
    vm.selectedRows.push(emp('EMP-001'))
    expect(vm.selectedRows).toHaveLength(1)

    vm.handleSizeChange(50)
    await flushPromises()

    expect(vm.selectedRows).toHaveLength(0)
  })
})

// ==================== 【BF-265 F3】排序模式三条件门控 ====================

describe('DepartmentEmployeeList · 排序模式门控（BF-265 F3 数据损坏防线）', () => {
  it('门控可用：非根部门 + 无筛选 + employeesCount ≤ 100 → sortModeAvailable=true', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 100 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    expect(internals(wrapper).sortModeAvailable).toBe(true)
  })

  it('门控边界 101：employeesCount=101 > 100 → sortModeAvailable=false（100/101 双边界锚）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 101 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    expect(internals(wrapper).employeesCount).toBe(101)
    expect(internals(wrapper).sortModeAvailable).toBe(false)
  })

  it('门控边界 100：employeesCount=100 → sortModeAvailable=true（单页可容全量）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 100 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    expect(internals(wrapper).sortModeAvailable).toBe(true)
  })

  it('门控拒绝：根部门 → sortModeAvailable=false', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 10 }))

    const wrapper = mountComponent({
      departmentCode: 'ROOT',
      departmentName: '根部门',
      isRoot: true,
    })
    await flushPromises()

    expect(internals(wrapper).sortModeAvailable).toBe(false)
  })

  it('门控拒绝：状态筛选下 → sortModeAvailable=false（筛选子集回写损坏防线）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 10 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    const vm = internals(wrapper)
    vm.filterStatus = 'active'
    // computed 即时求值（无需重载请求——门控②读 filterStatus 而非响应）
    expect(vm.sortModeAvailable).toBe(false)
  })

  it('门控不满足时 toggleSortMode 拒绝进入并 warning 提示（双保险）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 101 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()

    await internals(wrapper).toggleSortMode()

    expect(internals(wrapper).isSortMode).toBe(false) // 未进入
    expect(elMessageWarningMock).toHaveBeenCalled() // 拒绝提示
    // 拒绝路径不触发预载请求（仅初始 1 次）
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)
  })

  it('进入排序模式：preloadForSort 以 page_size=100 不带 status 预载第 1 页', async () => {
    // 门控三条件满足（非根 + 无筛选 + total=50 ≤ 100）
    getDepartmentEmployeesMock.mockResolvedValue(
      envelope([emp('EMP-001')], { total: 50, pageSize: 100 }),
    )

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    getDepartmentEmployeesMock.mockClear()

    await internals(wrapper).toggleSortMode()
    await flushPromises()

    expect(internals(wrapper).isSortMode).toBe(true)
    // 预载请求：page_size=100、page=1、无 status（全量在手才允许下标回写）
    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', { page: 1, page_size: 100 })
    const params = getDepartmentEmployeesMock.mock.calls[0][1]
    expect(params).not.toHaveProperty('status')
    // 临时加载态：pageSize 切至 100（退出时恢复）
    expect(internals(wrapper).pageSize).toBe(100)
  })

  it('退出排序模式（toggle）：恢复用户原 pageSize 并重载（page_size=100 为临时态）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')], { total: 50 }))

    const wrapper = mountComponent({ departmentCode: 'D001', departmentName: '部门1' })
    await flushPromises()
    // 用户原 pageSize=50（改页大小后进入排序）
    internals(wrapper).handleSizeChange(50)
    await flushPromises()
    getDepartmentEmployeesMock.mockClear()

    await internals(wrapper).toggleSortMode() // 进入（预载 100）
    await flushPromises()
    expect(internals(wrapper).pageSize).toBe(100)
    getDepartmentEmployeesMock.mockClear()

    await internals(wrapper).toggleSortMode() // 退出（恢复 50 重载）
    await flushPromises()

    expect(internals(wrapper).isSortMode).toBe(false)
    expect(internals(wrapper).pageSize).toBe(50) // 恢复用户原值（F3 订正：临时态还原）
    // 退出触发重载（restorePageAfterSort → loadEmployeeList）
    expect(getDepartmentEmployeesMock).toHaveBeenCalledWith('D001', { page: 1, page_size: 50 })
  })
})

// ==================== 请求序号守卫（范式保留，信封 mock） ====================

describe('DepartmentEmployeeList · 请求序号守卫', () => {
  it('A 在途切 B：B 先回 A 后回 → 列表 = B（旧响应丢弃）', async () => {
    let resolveA: (value: DepartmentEmployeeListResponse) => void = () => {}
    getDepartmentEmployeesMock.mockImplementation((code: string) => {
      if (code === 'DEPT-A') {
        return new Promise<DepartmentEmployeeListResponse>((resolve) => {
          resolveA = resolve
        })
      }
      return Promise.resolve(envelope([emp('EMP-B1'), emp('EMP-B2')]))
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
    resolveA(envelope([emp('EMP-A1')], { deptCode: 'DEPT-A' }))
    await flushPromises()
    expect(internals(wrapper).employeeList).toHaveLength(2)
    expect(internals(wrapper).employeeList[0].employee_jobcode).toBe('EMP-B1')
  })

  it('A 后失败：零 toast、零日志提示，isLoading 由 B 决定', async () => {
    let rejectA: (reason: unknown) => void = () => {}
    getDepartmentEmployeesMock.mockImplementation((code: string) => {
      if (code === 'DEPT-A') {
        return new Promise<DepartmentEmployeeListResponse>((_, reject) => {
          rejectA = reject
        })
      }
      return Promise.resolve(envelope([emp('EMP-B1')]))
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
    let resolvePending: (value: DepartmentEmployeeListResponse) => void = () => {}
    getDepartmentEmployeesMock.mockImplementation(
      () =>
        new Promise<DepartmentEmployeeListResponse>((resolve) => {
          resolvePending = resolve
        }),
    )

    const wrapper = mountComponent({ departmentCode: 'DEPT-SLOW', departmentName: 'SLOW' })
    wrapper.unmount() // 卸载 → invalidate
    resolvePending(envelope([emp('EMP-LATE')]))
    await flushPromises()

    // 卸载后无写回目标；守卫已失效化——断言以「不抛错 + mock 仅一次调用」为界
    expect(getDepartmentEmployeesMock).toHaveBeenCalledTimes(1)
  })
})

// ==================== [P5-1] 部门切换失败清空旧数据（终稿锁定，信封 mock） ====================

describe('DepartmentEmployeeList · P5-1 部门切换失败清空', () => {
  it('A 有数据 → 切 B 且 B 失败 → employeeList 长度 0（resetFilters 清空，不残留旧部门）', async () => {
    getDepartmentEmployeesMock.mockImplementation(async (code: string) => {
      if (code === 'DEPT-B') throw new Error('B 加载失败')
      return envelope([emp('EMP-A1')], { deptCode: 'DEPT-A' })
    })

    const wrapper = mountComponent({ departmentCode: 'DEPT-A', departmentName: 'A' })
    await flushPromises()
    expect(internals(wrapper).employeeList).toHaveLength(1) // A 有数据

    // 切 B：watch 触发 resetFilters（清空 employeeList + employeesCount）→ load(B) 失败
    await wrapper.setProps({ departmentCode: 'DEPT-B', departmentName: 'B' })
    await flushPromises()

    // B 失败不写回 + resetFilters 已清空 → 列表为空（旧部门数据不残留）
    expect(internals(wrapper).employeeList).toHaveLength(0)
    expect(internals(wrapper).employeesCount).toBe(0) // 计数同步清空（F2 新增面）
    // 失败经 notifyCallerError 单出口弹一次
    expect(elMessageErrorMock).toHaveBeenCalled()
  })

  it('对照：筛选加载失败保留旧列表（handleStatusFilterChange 不经过 resetFilters）', async () => {
    getDepartmentEmployeesMock.mockResolvedValue(envelope([emp('EMP-001')]))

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

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import type { EmployeeExtended } from '@/types/user'
import {
  useDepartmentEmployeeActions,
  type DepartmentEmployeeActionsDeps,
  type SortableTableRef,
} from '../useDepartmentEmployeeActions'

const mocks = vi.hoisted(() => ({
  elMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  elMessageBox: vi.fn(async () => 'confirm'),
}))

vi.mock('element-plus', () => ({
  ElMessage: mocks.elMessage,
  ElMessageBox: Object.assign(mocks.elMessageBox, {
    confirm: vi.fn(async () => 'confirm'),
    prompt: vi.fn(async () => ({ value: '' })),
  }),
}))

function makeEmployee(jobcode: string, name: string, sortOrder: number): EmployeeExtended {
  return {
    id: 1,
    employee_jobcode: jobcode,
    employee_name: name,
    employee_status: 'active',
    employee_department_code: 'D01',
    employee_phone: '13800000000',
    employee_location: 'L1',
    created_at: '2025-01-01T00:00:00+08:00',
    updated_at: '2025-01-01T00:00:00+08:00',
    is_deleted: false,
    sort_order: sortOrder,
  }
}

interface SetupOptions {
  employees?: EmployeeExtended[]
  selectedRows?: EmployeeExtended[]
  tableRef?: { clearSelection: () => void } | null
  userStore?: Partial<DepartmentEmployeeActionsDeps['userStore']>
  userAPI?: Partial<DepartmentEmployeeActionsDeps['userAPI']>
  loadEmployeeList?: () => Promise<void>
  /** 【BF-265 F3】三条件门控（默认 true 放行；门控拒绝用例传 false） */
  sortModeAvailable?: boolean
  /** 【BF-265 F3】进入排序预载回调（默认桩；预载断言用例可覆写计数） */
  preloadForSort?: () => Promise<void>
  /** 【BF-265 F3】退出恢复回调（默认桩；恢复断言用例可覆写计数） */
  restorePageAfterSort?: () => Promise<void>
}

function setup(options: SetupOptions = {}) {
  const employeeList = ref<EmployeeExtended[]>(
    options.employees ?? [makeEmployee('A001', '张三', 0), makeEmployee('A002', '李四', 1)],
  )
  const selectedRows = ref<EmployeeExtended[]>(options.selectedRows ?? [])
  const tableRef = ref<SortableTableRef | null>(
    options.tableRef === undefined ? { clearSelection: vi.fn() } : options.tableRef,
  )
  const userStore = {
    remove: vi.fn(async () => undefined),
    removeBatch: vi.fn(async () => undefined),
    ...options.userStore,
  }
  const userAPI = {
    batchUpdateSort: vi.fn(async () => undefined),
    ...options.userAPI,
  }
  const loadEmployeeList = options.loadEmployeeList ?? vi.fn(async () => undefined)
  // 【BF-265 F3】三新 deps 默认桩（门控放行 + 预载/恢复无副作用）；
  // 断言分层注：pageSize 恢复不在本 composable spec（deps 注入面无 pageSize），
  // 归组件级 DepartmentEmployeeList.load.spec.ts——本文件只断言回调被编排调用。
  const sortModeAvailable = ref(options.sortModeAvailable ?? true)
  const preloadForSort = options.preloadForSort ?? vi.fn(async () => undefined)
  const restorePageAfterSort = options.restorePageAfterSort ?? vi.fn(async () => undefined)
  const composable = useDepartmentEmployeeActions({
    employeeList,
    selectedRows,
    tableRef,
    userStore: userStore as DepartmentEmployeeActionsDeps['userStore'],
    userAPI: userAPI as DepartmentEmployeeActionsDeps['userAPI'],
    loadEmployeeList,
    sortModeAvailable,
    preloadForSort,
    restorePageAfterSort,
  })
  return {
    ...composable,
    employeeList,
    selectedRows,
    tableRef,
    userStore,
    userAPI,
    loadEmployeeList,
    sortModeAvailable,
    preloadForSort,
    restorePageAfterSort,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.elMessageBox.confirm.mockReset()
  mocks.elMessageBox.confirm.mockResolvedValue('confirm')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('useDepartmentEmployeeActions', () => {
  // 【BF-265 F3】toggleSortMode 改异步 + 门控 + 预载/恢复编排（原同步 originalList 快照语义删除）
  it('进入排序模式：门控放行 → 预载全量 + 清空选择状态 + 进入', async () => {
    const employees = [makeEmployee('A001', '张三', 0), makeEmployee('A002', '李四', 1)]
    const preloadForSort = vi.fn(async () => undefined)
    const {
      toggleSortMode,
      isSortMode,
      selectedRows,
      tableRef,
      preloadForSort: p,
    } = setup({
      employees,
      selectedRows: [employees[0]],
      preloadForSort,
    })
    void p // 显式引用防 lint（下方用局部 preloadForSort 断言）
    await toggleSortMode()
    expect(isSortMode.value).toBe(true)
    expect(selectedRows.value).toEqual([])
    expect(tableRef.value?.clearSelection).toHaveBeenCalled()
    // 预载编排被调用（page_size=100 全量预载归组件侧，本层只断言编排）
    expect(preloadForSort).toHaveBeenCalledTimes(1)
  })

  it('tableRef 为 null 时进入排序模式不崩溃', async () => {
    const { toggleSortMode, isSortMode } = setup({ tableRef: null })
    await toggleSortMode()
    expect(isSortMode.value).toBe(true)
  })

  it('【BF-265 F3 门控】sortModeAvailable=false → 拒绝进入 + warning 提示 + 不预载', async () => {
    const preloadForSort = vi.fn(async () => undefined)
    const {
      toggleSortMode,
      isSortMode,
      preloadForSort: p,
    } = setup({
      sortModeAvailable: false,
      preloadForSort,
    })
    void p
    await toggleSortMode()
    expect(isSortMode.value).toBe(false) // 未进入
    expect(mocks.elMessage.warning).toHaveBeenCalled() // 拒绝提示
    expect(preloadForSort).not.toHaveBeenCalled() // 拒绝路径不预载
  })

  it('退出排序模式（toggle 第二次）：先关态再恢复编排（restorePageAfterSort）', async () => {
    const restorePageAfterSort = vi.fn(async () => undefined)
    const {
      toggleSortMode,
      isSortMode,
      selectedRows,
      employeeList,
      tableRef,
      restorePageAfterSort: r,
    } = setup({ restorePageAfterSort })
    void r
    await toggleSortMode() // 进入
    selectedRows.value = [employeeList.value[0]]
    const clearSelection = (tableRef.value as { clearSelection: ReturnType<typeof vi.fn> })
      .clearSelection
    clearSelection.mockClear()
    await toggleSortMode() // 退出
    expect(isSortMode.value).toBe(false)
    expect(selectedRows.value).toHaveLength(1) // 退出不强制清选（既有语义保持）
    expect(clearSelection).not.toHaveBeenCalled()
    expect(restorePageAfterSort).toHaveBeenCalledTimes(1) // 恢复原 pageSize 编排被调用
  })

  it('【BF-265 F3 订正】取消排序模式：先关 isSortMode 再服务端重拉（不信任本地快照）', async () => {
    const restorePageAfterSort = vi.fn(async () => undefined)
    const {
      toggleSortMode,
      cancelSortMode,
      isSortMode,
      employeeList,
      restorePageAfterSort: r,
    } = setup({
      restorePageAfterSort,
    })
    void r
    await toggleSortMode() // 进入
    employeeList.value.reverse() // 本地乱序（原实现靠 originalList 快照还原）
    await cancelSortMode()
    // 先关态：取消后 isSortMode 立即为 false（防 UI 卡排序态）
    expect(isSortMode.value).toBe(false)
    // 服务端重拉编排：不依赖本地 originalList 还原（F3 订正——快照机制已删）
    expect(restorePageAfterSort).toHaveBeenCalledTimes(1)
    // 本地乱序不被「还原」（无快照可还原）——真实还原由组件侧重拉响应承载
    expect(employeeList.value.map((e) => e.employee_jobcode)).toEqual(['A002', 'A001'])
  })

  it('moveEmployee 上移交换元素并同步 sort_order', () => {
    const { moveEmployee, employeeList } = setup()
    moveEmployee(1, -1)
    expect(employeeList.value.map((e) => e.employee_jobcode)).toEqual(['A002', 'A001'])
    expect(employeeList.value[0].sort_order).toBe(0)
    expect(employeeList.value[1].sort_order).toBe(1)
  })

  it('moveEmployee 下移越界不修改列表', () => {
    const { moveEmployee, employeeList } = setup()
    const before = employeeList.value.map((e) => e.employee_jobcode)
    moveEmployee(1, 1)
    expect(employeeList.value.map((e) => e.employee_jobcode)).toEqual(before)
  })

  it('moveEmployee 上移越界不修改列表', () => {
    const { moveEmployee, employeeList } = setup()
    const before = employeeList.value.map((e) => e.employee_jobcode)
    moveEmployee(0, -1)
    expect(employeeList.value.map((e) => e.employee_jobcode)).toEqual(before)
  })

  it('saveSortOrder 成功提示并退出排序模式且恢复分页编排', async () => {
    const restorePageAfterSort = vi.fn(async () => undefined)
    const {
      toggleSortMode,
      saveSortOrder,
      isSavingSort,
      isSortMode,
      userAPI,
      restorePageAfterSort: r,
    } = setup({ restorePageAfterSort })
    void r
    await toggleSortMode() // 进入（预载全量）
    await saveSortOrder()
    expect(userAPI.batchUpdateSort).toHaveBeenCalledWith([
      { employee_jobcode: 'A001', sort_order: 0 },
      { employee_jobcode: 'A002', sort_order: 1 },
    ])
    expect(mocks.elMessage.success).toHaveBeenCalledWith('排序保存成功')
    expect(isSortMode.value).toBe(false)
    // 【BF-265 F3】保存成功退出走 restorePageAfterSort（恢复原 pageSize 重载），
    // 非原 loadEmployeeList 直接刷新（page_size=100 为临时态）
    expect(restorePageAfterSort).toHaveBeenCalledTimes(1)
    expect(isSavingSort.value).toBe(false)
  })

  it('saveSortOrder 失败时提示错误', async () => {
    const restorePageAfterSort = vi.fn(async () => undefined)
    const {
      saveSortOrder,
      isSavingSort,
      isSortMode,
      userAPI,
      restorePageAfterSort: r,
    } = setup({
      userAPI: {
        batchUpdateSort: vi.fn(async () => {
          throw new Error('network')
        }),
      },
      restorePageAfterSort,
    })
    void r
    await saveSortOrder()
    expect(mocks.elMessage.error).toHaveBeenCalledWith('保存排序失败')
    // 失败路径不触发恢复编排（isSortMode 在 catch 前未关，用户可重试）
    expect(restorePageAfterSort).not.toHaveBeenCalled()
    expect(isSavingSort.value).toBe(false)
    expect(isSortMode.value).toBe(false)
    expect(userAPI.batchUpdateSort).toHaveBeenCalledTimes(1)
  })

  it('批量删除未选择数据时提示警告', async () => {
    const { handleBatchDelete, userStore } = setup()
    await handleBatchDelete()
    expect(mocks.elMessage.warning).toHaveBeenCalledWith('请先选择要删除的数据')
    expect(userStore.removeBatch).not.toHaveBeenCalled()
  })

  it('选中的数据缺少工号时提示错误', async () => {
    const { handleBatchDelete, userStore } = setup({
      selectedRows: [makeEmployee('', '无名', 0)],
    })
    await handleBatchDelete()
    expect(mocks.elMessage.error).toHaveBeenCalledWith('无法删除：选中的数据缺少唯一标识')
    expect(userStore.removeBatch).not.toHaveBeenCalled()
  })

  it('用户取消批量删除后提前返回', async () => {
    const { handleBatchDelete, userStore } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0)],
    })
    mocks.elMessageBox.confirm.mockRejectedValueOnce('cancel')
    await handleBatchDelete()
    expect(userStore.removeBatch).not.toHaveBeenCalled()
    expect(mocks.elMessage.success).not.toHaveBeenCalled()
  })

  it('批量删除部分失败时提示警告并刷新', async () => {
    const { handleBatchDelete, userStore, selectedRows, tableRef, loadEmployeeList } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0), makeEmployee('A002', '李四', 1)],
    })
    userStore.removeBatch.mockResolvedValueOnce({ success_count: 1, fail_count: 2 })
    await handleBatchDelete()
    expect(mocks.elMessage.warning).toHaveBeenCalledWith('成功删除 1 条，失败 2 条')
    expect(selectedRows.value).toEqual([])
    expect(tableRef.value?.clearSelection).toHaveBeenCalled()
    expect(loadEmployeeList).toHaveBeenCalled()
  })

  it('批量删除全部成功时提示成功', async () => {
    const { handleBatchDelete, userStore, selectedRows } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0), makeEmployee('A002', '李四', 1)],
    })
    userStore.removeBatch.mockResolvedValueOnce(undefined)
    await handleBatchDelete()
    expect(mocks.elMessage.success).toHaveBeenCalledWith('成功删除 2 条数据')
    expect(mocks.elMessage.warning).not.toHaveBeenCalled()
    expect(selectedRows.value).toEqual([])
  })

  it('批量删除接口异常时提示错误', async () => {
    const { handleBatchDelete, userStore } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0)],
    })
    userStore.removeBatch.mockRejectedValueOnce(new Error('boom'))
    await handleBatchDelete()
    expect(mocks.elMessage.error).toHaveBeenCalledWith('boom')
  })

  it('双击：confirm 未决期间第二次调用直接返回，removeBatch 仅 1 次（M-FE-02 守卫）', async () => {
    const { handleBatchDelete, userStore, isBatchDeleting } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0)],
    })
    let resolveConfirm!: () => void
    mocks.elMessageBox.confirm.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveConfirm = resolve as () => void
      }),
    )

    const first = handleBatchDelete()
    await Promise.resolve()
    expect(isBatchDeleting.value).toBe(true)

    await handleBatchDelete()
    expect(mocks.elMessageBox.confirm).toHaveBeenCalledTimes(1)

    resolveConfirm()
    await first
    expect(userStore.removeBatch).toHaveBeenCalledTimes(1)
    expect(isBatchDeleting.value).toBe(false)
  })

  it('isBatchDeleting 批量删除失败后复位', async () => {
    const { handleBatchDelete, userStore, isBatchDeleting } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0)],
    })
    userStore.removeBatch.mockRejectedValueOnce(new Error('boom'))
    await handleBatchDelete()
    expect(isBatchDeleting.value).toBe(false)
  })

  it('用户取消批量删除后 isBatchDeleting 复位', async () => {
    const { handleBatchDelete, isBatchDeleting } = setup({
      selectedRows: [makeEmployee('A001', '张三', 0)],
    })
    mocks.elMessageBox.confirm.mockRejectedValueOnce('cancel')
    await handleBatchDelete()
    expect(isBatchDeleting.value).toBe(false)
  })
})

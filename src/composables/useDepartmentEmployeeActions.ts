/**
 * 部门人员列表「排序编辑 + 批量删除」操作逻辑
 * （自 DepartmentEmployeeList.vue 物理提取；【BF-265 F3】排序守恒门控异步化改造）
 *
 * 响应式安全：employeeList / selectedRows 以 Ref 注入，tableRef 以对象引用注入，
 * 所有读写均通过 .value 进行，与原组件内实现行为一致。
 *
 * 【BF-265 F3 排序守恒（数据损坏防线）】分页化后 employeeList 仅含当前页——
 * saveSortOrder 的全量下标回写（sort_order = index）若作用于非全量列表，会把
 * 部门内其他员工的 sort_order 覆盖为页内下标（跨页数据损坏）。门控三条件：
 * ① 非根部门；② 无状态筛选（筛选子集回写同样损坏离职/退休员工排序）；
 * ③ employeesCount ≤ 100（单页可容全量）。进入排序模式前经 preloadForSort
 * 以 page_size=100 不带 status 预载第 1 页（全量在手）；退出经 restorePageAfterSort
 * 恢复用户原 pageSize 重载（page_size=100 为临时加载态）。分页状态归组件侧，
 * 本 composable 只编排回调（deps 注入面无 pageSize）。
 */
import { ref, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { EmployeeExtended } from '@/types/user'
import { logError } from '@/utils/logger'
import { useEntityBatchDelete } from '@/composables/useEntityBatchDelete'

/** 表格实例的最小接口（仅使用 clearSelection） */
export interface SortableTableRef {
  clearSelection: () => void
}

/** 排序保存 API 的最小接口 */
interface UserActionsAPI {
  batchUpdateSort: (
    data: Array<{ employee_jobcode: string; sort_order: number }>,
  ) => Promise<unknown>
}

/** 操作逻辑依赖 */
export interface DepartmentEmployeeActionsDeps {
  /** 人员列表（当前页，响应式；排序模式下为预载全量） */
  employeeList: Ref<EmployeeExtended[]>
  /** 当前选中的行数据（批量删除用） */
  selectedRows: Ref<EmployeeExtended[]>
  /** 表格组件引用（用于 clearSelection） */
  tableRef: Ref<SortableTableRef | null>
  /** 用户 store（删除用） */
  userStore: {
    remove: (jobcode: string) => Promise<unknown>
    removeBatch: (
      jobcodes: string[],
    ) => Promise<{ fail_count?: number; success_count?: number } | undefined>
  }
  /** 排序/删除 API */
  userAPI: UserActionsAPI
  /** 操作成功后刷新列表的回调 */
  loadEmployeeList: () => Promise<void>
  /**
   * 【BF-265 F3】排序模式可用性（三条件门控：非根部门 + 无状态筛选 + employeesCount ≤ 100）。
   * 组件侧 computed 注入；false 时 toggleSortMode 拒绝进入并提示。
   */
  sortModeAvailable: Ref<boolean>
  /**
   * 【BF-265 F3】进入排序模式预载回调：page_size=100 不带 status 重载第 1 页
   * （组件侧编排临时加载态；全量在手才允许 saveSortOrder 下标回写）。
   */
  preloadForSort: () => Promise<void>
  /**
   * 【BF-265 F3】退出排序模式恢复回调：恢复用户原 pageSize 并重载对应页
   * （page_size=100 为临时加载态；组件侧编排，受 loadSeq 守卫）。
   */
  restorePageAfterSort: () => Promise<void>
}

/** 创建排序与批量删除操作逻辑 */
export function useDepartmentEmployeeActions(deps: DepartmentEmployeeActionsDeps) {
  const {
    employeeList,
    selectedRows,
    tableRef,
    userStore,
    userAPI,
    loadEmployeeList,
    sortModeAvailable,
    preloadForSort,
    restorePageAfterSort,
  } = deps

  // ===== 排序编辑状态 =====

  /** 排序编辑模式 */
  const isSortMode = ref(false)

  /** 保存排序中 */
  const isSavingSort = ref(false)

  /**
   * 切换排序编辑模式（【BF-265 F3】异步 + 三条件门控）
   * 进入：门控不满足（sortModeAvailable=false）拒绝并提示；满足则经 preloadForSort
   * 以 page_size=100 不带 status 预载第 1 页（全量在手），再清空选择状态进入。
   * 退出：经 restorePageAfterSort 恢复用户原 pageSize 重载（page_size=100 为临时态）。
   * 不再保存 originalList 快照——退出即服务端重拉，不信任本地还原（F3 订正）。
   */
  const toggleSortMode = async () => {
    if (!isSortMode.value) {
      // 进入排序模式：三条件门控（数据损坏防线，组件侧禁用态双保险）
      if (!sortModeAvailable.value) {
        ElMessage.warning('当前不满足排序编辑条件（需非根部门、无状态筛选、人数 ≤100）')
        return
      }
      // 预载全量（page_size=100 第 1 页无 status）——employeeList 实含全量后才允许下标回写
      await preloadForSort()
      tableRef.value?.clearSelection()
      selectedRows.value = []
      isSortMode.value = true
    } else {
      // 退出排序模式：恢复用户原 pageSize 并重载（先关态再 await，防 UI 卡排序态）
      isSortMode.value = false
      await restorePageAfterSort()
    }
  }

  /**
   * 取消排序模式（【BF-265 F3】异步：先关态再服务端重拉，不信任本地快照还原）
   */
  const cancelSortMode = async () => {
    // 先关 isSortMode 再 await 重载——防重载期间 UI 卡在排序态（F3 订正）
    isSortMode.value = false
    await restorePageAfterSort()
  }

  /**
   * 移动人员排序（上移/下移）
   * @param index 当前索引
   * @param direction 移动方向（-1=上移，1=下移）
   */
  const moveEmployee = (index: number, direction: number) => {
    const newIndex = index + direction
    if (newIndex < 0 || newIndex >= employeeList.value.length) return

    // 交换数组元素
    const temp = employeeList.value[index]
    employeeList.value[index] = employeeList.value[newIndex]
    employeeList.value[newIndex] = temp

    // 同步更新 sort_order 值
    employeeList.value.forEach((item, idx) => {
      item.sort_order = idx
    })
  }

  /**
   * 保存排序到后端（【BF-265 F3】全量下标回写仅门控成立后可达）
   * 前置：toggleSortMode 门控三条件 + preloadForSort 已确保 employeeList 实含全量
   * （page_size=100 第 1 页无 status）——sort_order = index 全量回写作用于全量列表，
   * 不覆盖部门内其他员工排序。退出走 restorePageAfterSort 恢复用户原 pageSize。
   */
  const saveSortOrder = async () => {
    try {
      isSavingSort.value = true
      const sortData = employeeList.value.map((item, index) => ({
        employee_jobcode: item.employee_jobcode,
        sort_order: index,
      }))

      await userAPI.batchUpdateSort(sortData)
      ElMessage.success('排序保存成功')
      // 先关态再 await 恢复——防重载期间 UI 卡排序态（F3 订正，与 cancelSortMode 同序）
      isSortMode.value = false
      await restorePageAfterSort()
    } catch (error) {
      logError('composables/useDepartmentEmployeeActions', '保存排序失败:', error)
      ElMessage.error('保存排序失败')
    } finally {
      isSavingSort.value = false
    }
  }

  // [M-FE-02] 批删委托 useEntityBatchDelete 单源（连点守卫 + 语义逐字保留：
  // 取键 employee_jobcode、部分失败 warning、成功提示含条数、清选含 tableRef 双动作）
  const { handleBatchDelete: runBatchDelete, isBatchDeleting } = useEntityBatchDelete<
    EmployeeExtended,
    { fail_count?: number; success_count?: number } | undefined
  >({
    getIds: (rows) =>
      rows.map((row) => row.employee_jobcode).filter((code): code is string => !!code),
    removeBatch: (jobcodes) => userStore.removeBatch(jobcodes),
    onSuccess: (result, jobcodes) => {
      // 处理部分失败情况
      if (result && 'fail_count' in result && result.fail_count && result.fail_count > 0) {
        ElMessage.warning(`成功删除 ${result.success_count} 条，失败 ${result.fail_count} 条`)
      } else {
        ElMessage.success(`成功删除 ${jobcodes.length} 条数据`)
      }
    },
    clearSelection: () => {
      // 清空选择状态（表格勾选 + 选中行数据双动作）
      tableRef.value?.clearSelection()
      selectedRows.value = []
    },
    refresh: loadEmployeeList,
    logTag: 'composables/useDepartmentEmployeeActions',
  })

  /**
   * 批量删除人员
   * 弹出确认框，确认后调用 userStore.removeBatch 执行批量删除
   * 删除成功后清空选择状态并刷新列表
   */
  const handleBatchDelete = async () => {
    await runBatchDelete(selectedRows.value)
  }

  return {
    isSortMode,
    isSavingSort,
    isBatchDeleting,
    toggleSortMode,
    cancelSortMode,
    moveEmployee,
    saveSortOrder,
    handleBatchDelete,
  }
}

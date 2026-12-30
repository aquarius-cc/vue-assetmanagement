<!--
  DepartmentEmployeeList.vue
  部门人员列表组件

  功能：
    - 展示部门下的人员列表（el-table + el-pagination）
    - 支持按人员状态筛选（在职/离职/退休）
    - 支持新增人员、批量导入
    - 支持人员排序编辑（上移/下移）
    - 支持批量选择删除（全选/部分选择）

  数据来源：departmentAPI.getDepartmentEmployeeList()
  不使用 CommonList（因其依赖 usePaginationSearch + store），
  直接使用 el-table + el-pagination 实现列表和分页。

  批量删除说明：
    - 使用 el-table 的 selection 列实现行选择
    - 选择状态通过 @selection-change 事件同步到 selectedRows
    - 排序模式下自动隐藏选择列，避免操作冲突
    - 切换部门时自动清空选择状态，防止跨部门选择残留
    - 调用 userStore.removeBatch() 执行批量删除（后端已支持）
-->
<template>
  <el-card class="department-employee-list">
    <template #header>
      <div class="card-header">
        <div class="header-title">
          <el-icon><User /></el-icon>
          <span>人员列表</span>
          <el-tag size="small" type="info" class="count-tag"> {{ employeesCount }} 人 </el-tag>
        </div>

        <!--
          人员状态筛选区域
          位置：卡片头部右侧，与操作按钮同行
          功能：按人员状态（在职/离职/退休）筛选列表
          设计：使用单选下拉框，简洁直观
        -->
        <div class="header-filters">
          <el-select
            v-model="filterStatus"
            placeholder="选择状态"
            clearable
            size="small"
            style="width: 120px"
            @change="handleStatusFilterChange"
          >
            <el-option
              v-for="option in statusOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </div>

        <div class="header-actions">
          <el-button
            :type="isSortMode ? 'success' : 'default'"
            size="small"
            :disabled="!sortModeAvailable"
            :title="sortModeDisabledHint"
            @click="toggleSortMode"
          >
            <el-icon><Sort /></el-icon>
            {{ isSortMode ? '完成排序' : '排序编辑' }}
          </el-button>
          <el-button type="primary" size="small" @click="handleAddEmployee">
            <el-icon><Plus /></el-icon>
            新增人员
          </el-button>
          <el-button type="success" size="small" @click="handleBatchImport">
            <el-icon><Upload /></el-icon>
            批量导入
          </el-button>
          <!-- 批量删除按钮：仅在非排序模式下显示，选中数据时可用 -->
          <el-button
            v-if="!isSortMode"
            type="danger"
            size="small"
            :disabled="selectedRows.length === 0"
            :loading="isBatchDeleting"
            @click="handleBatchDelete"
          >
            <el-icon><Delete /></el-icon>
            批量删除 ({{ selectedRows.length }})
          </el-button>
        </div>
      </div>
    </template>

    <!-- 人员表格（【BF-265】服务端已返回当前页，:data 收敛为 employeeList，删 paginatedData 假分页） -->
    <el-table
      ref="tableRef"
      :data="employeeList"
      row-key="employee_jobcode"
      border
      stripe
      v-loading="isLoading"
      @row-click="handleRowClick"
      @selection-change="handleSelectionChange"
      class="employee-table"
    >
      <!-- 排序模式：显示序号和上移/下移按钮 -->
      <el-table-column v-if="isSortMode" label="序号" width="70" align="center">
        <template #default="{ $index }">
          <span class="sort-index">{{ $index + 1 }}</span>
        </template>
      </el-table-column>

      <!-- 批量选择列：仅在非排序模式下显示，支持全选/部分选择 -->
      <el-table-column v-if="!isSortMode" type="selection" width="55" align="center" />

      <el-table-column label="姓名" prop="employee_name" min-width="100" />
      <el-table-column label="工号" prop="employee_jobcode" min-width="110" />
      <el-table-column label="状态" prop="employee_status" min-width="80">
        <template #default="{ row }">
          <StatusTag :status="row.employee_status" map-type="employee" size="small" />
        </template>
      </el-table-column>
      <el-table-column label="电话" prop="employee_phone" min-width="130" />
      <el-table-column label="位置" prop="employee_location" min-width="130" />
      <el-table-column
        label="描述"
        prop="employee_description"
        min-width="150"
        show-overflow-tooltip
      />
      <el-table-column label="排序" prop="sort_order" width="70" align="center" />

      <!-- 排序模式：上移/下移操作列 -->
      <el-table-column v-if="isSortMode" label="操作" width="120" fixed="right" align="center">
        <template #default="{ $index }">
          <el-button
            link
            type="primary"
            size="small"
            :disabled="$index === 0"
            @click.stop="moveEmployee($index, -1)"
          >
            上移
          </el-button>
          <el-button
            link
            type="primary"
            size="small"
            :disabled="$index === employeeList.length - 1"
            @click.stop="moveEmployee($index, 1)"
          >
            下移
          </el-button>
        </template>
      </el-table-column>

      <!-- 普通模式：编辑操作列 -->
      <el-table-column v-else label="操作" width="80" fixed="right" align="center">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click.stop="handleEditEmployee(row)">
            编辑
          </el-button>
          <el-button link type="danger" size="small" @click.stop="handleDeleteEmployee(row)">
            删除
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <!-- 排序模式：保存/取消按钮 -->
    <div v-if="isSortMode" class="sort-actions">
      <el-button type="primary" :loading="isSavingSort" @click="saveSortOrder">
        保存排序
      </el-button>
      <el-button @click="cancelSortMode">取消</el-button>
    </div>

    <!-- 普通模式：分页（【BF-265】total 用后端 employees_count，翻页/改页触发服务端请求） -->
    <div v-else class="pagination-wrapper">
      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="PAGE_SIZE_OPTIONS"
        :total="employeesCount"
        layout="total, sizes, prev, pager, next"
        background
        size="small"
        @current-change="handleCurrentChange"
        @size-change="handleSizeChange"
      />
    </div>
  </el-card>
</template>

<script setup lang="ts">
/**
 * 部门人员列表组件
 *
 * 【BF-265 ①A/②(i)/③(a)】服务端真分页改造：
 * - 翻页/改页/筛选变更触发服务端请求（后端强制分页：无参第 1 页，page_size 缺省 20）
 * - 根部门单次 include_descendants=true（后端子树单查询，替代前端逐子部门 N 次请求）
 * - 计数/分页 total 用后端 employees_count（筛选后总数）
 * - 删除/批删后按 total_pages 夹取 currentPage 防末页空页
 *
 * Props:
 *   - departmentCode: 部门编码
 *   - departmentName: 部门名称
 *   - isRoot: 是否为根部门（根部门时 include_descendants=true 聚合子树）
 *
 * 数据来源：departmentStore.getDepartmentEmployees()（8 键分页信封）
 * 不使用 CommonList（因其依赖 usePaginationSearch + store），
 * 直接使用 el-table + el-pagination 实现列表和分页。
 *
 * 批量删除功能：
 *   - selectedRows: 当前选中的行数据
 *   - handleSelectionChange: 表格选择变化回调
 *   - handleBatchDelete: 批量删除处理方法
 *   - tableRef: 表格组件引用，用于调用 clearSelection
 */
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { User, Plus, Upload, Sort, Delete } from '@element-plus/icons-vue'
import { getDepartmentEmployees } from '@/stores/departmentStore'
import type { EmployeeExtended, EmployeeStatus } from '@/types/user'
import type {
  DepartmentEmployeeListQueryParams,
  DepartmentEmployeeListResponse,
} from '@/types/department'
import { useUserStore } from '@/stores/userStore'
import StatusTag from '@/components/commoncomponents/StatusTag.vue'
import { useDepartmentEmployeeActions } from '@/composables/useDepartmentEmployeeActions'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/utils/pagination'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'
import { createRequestSequence } from '@/utils/requestSequence'

// ==================== Props ====================

interface Props {
  /** 部门编码 */
  departmentCode: string
  /** 部门名称 */
  departmentName: string
  /** 是否为根部门（根部门时 include_descendants=true 聚合子树） */
  isRoot?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  isRoot: false,
})

// ==================== 状态定义 ====================

const router = useRouter()
const userStore = useUserStore()

/** 【BF-265】当前页员工（服务端分页，非全量——排序守恒门控以 employeesCount 判定） */
const employeeList = ref<EmployeeExtended[]>([])

/** 【BF-265】筛选后总数（后端 employees_count；头部计数与分页 total 单源） */
const employeesCount = ref(0)

/** 加载状态 */
const isLoading = ref(false)

/** 表格组件引用，用于调用 clearSelection 等方法 */
const tableRef = ref<InstanceType<(typeof import('element-plus'))['ElTable']> | null>(null)

/** 当前选中的行数据（批量删除用） */
const selectedRows = ref<EmployeeExtended[]>([])

/** 分页：当前页码 */
const currentPage = ref(1)

/** 分页：每页条数（【BF-265 P1-1】DEFAULT_PAGE_SIZE=20 单源，与后端缺省口径一致） */
const pageSize = ref(DEFAULT_PAGE_SIZE)

/**
 * 筛选：人员状态（空字符串表示全部）
 * 可选值：''（全部）、'active'（在职）、'left'（离职）、'retirement'（退休）
 */
const filterStatus = ref<'' | EmployeeStatus>('')

/**
 * 筛选选项列表
 * 定义下拉框中显示的选项
 * - 全部：显示所有人员
 * - 在职：只显示在职人员
 * - 离职：只显示离职人员
 * - 退休：只显示退休人员
 */
const statusOptions = [
  { label: '全部', value: '' },
  { label: '在职', value: 'active' as EmployeeStatus },
  { label: '离职', value: 'left' as EmployeeStatus },
  { label: '退休', value: 'retirement' as EmployeeStatus },
]

// ==================== 计算属性 ====================

/**
 * 【BF-265 F3】排序模式可用性（三条件门控，数据损坏防线）：
 * ① 非根部门；② 无状态筛选（筛选子集下标回写会覆盖离职/退休员工旧 sort_order）；
 * ③ employees_count ≤ 100（单页可容全量，进入排序模式时以 page_size=100 预载）。
 * 不满足时按钮禁用（模板 :disabled + :title 提示）。
 */
const sortModeAvailable = computed(
  () => !props.isRoot && filterStatus.value === '' && employeesCount.value <= 100,
)

/** 排序模式禁用提示（门控不满足时展示原因） */
const sortModeDisabledHint = computed(() => {
  if (props.isRoot) return '根部门人员跨子树分布，暂不支持排序编辑'
  if (filterStatus.value !== '')
    return '状态筛选下暂不支持排序编辑（避免筛选子集回写覆盖其他员工排序）'
  return `人员数超过 ${100}，暂不支持排序编辑`
})

// ==================== 方法定义 ====================

// ==================== 请求序号守卫 ====================

// [第6批 性能①] 仅最新请求的响应可写状态：筛选变化/部门切换重放请求时，
// 旧响应（含旧错误与旧 loading 关闭）迟到不得覆盖新结果。范式同 usePagedList [M-14]，
// 生命周期归本组件（onBeforeUnmount 失效化，DepartmentManagement 非 keep-alive 已核实）。
const loadSeq = createRequestSequence()
onBeforeUnmount(() => loadSeq.invalidate())

/** 排序模式预载页容量（门控③上限镜像：≤100 才能单页容全量，F3 数据损坏防线） */
const SORT_PRELOAD_PAGE_SIZE = 100

/** 进入排序模式前的 pageSize 快照（退出时恢复，page_size=100 为临时加载态） */
let pageSizeBeforeSortMode = DEFAULT_PAGE_SIZE

/**
 * 【BF-265 F2】服务端分页加载（真分页替代本地 slice 假分页）
 * 通过 Store 层获取数据（而非直接调用 API），统一数据访问入口。
 *
 * 【BF-265 ③(a)】根部门（isRoot=true）单次 include_descendants=true——后端子树
 * path 物化路径单查询聚合，替代前端逐子部门编码收集 + 并发限流 N 次请求
 * （N+1 连接放大与跨页去重失真一并消除；原并发工具两符号已随裁决②删除）。
 *
 * 【BF-265 P1-2】翻页/改页显式清空 selectedRows（resetFilters 只覆盖部门切换，
 * 跨页批删会误删旧页选中行）。
 *
 * @param options.preloadForSortMode 排序模式预载（page_size=100 第 1 页，不带 status）
 */
const loadEmployeeList = async (options?: { preloadForSortMode?: boolean }) => {
  const mySeq = loadSeq.next()
  try {
    isLoading.value = true

    // 构建查询参数：status 筛选 + 分页（服务端真分页，无参后端强制第 1 页）
    const queryParams: DepartmentEmployeeListQueryParams = {
      page: currentPage.value,
      page_size: pageSize.value,
    }
    if (filterStatus.value) {
      queryParams.status = filterStatus.value
    }
    // 根部门子树聚合（单次请求，后端子树单查询）
    if (props.isRoot) {
      queryParams.include_descendants = true
    }
    // 排序预载：page_size=100 第 1 页、不带 status（全量在手才允许下标回写）
    if (options?.preloadForSortMode) {
      queryParams.page = 1
      queryParams.page_size = SORT_PRELOAD_PAGE_SIZE
      delete queryParams.status
    }

    const response: DepartmentEmployeeListResponse = await getDepartmentEmployees(
      props.departmentCode,
      queryParams,
    )
    // 过期响应：被更新请求取代，跳过状态写回（A 在途切 B，B 先回 A 后回 → 列表 = B）
    if (!loadSeq.isCurrent(mySeq)) return
    employeeList.value = response.employees ?? []
    employeesCount.value = response.employees_count ?? 0
    // 排序预载不落用户分页状态（currentPage/pageSize 保持用户原值，退出时恢复重载）
    if (!options?.preloadForSortMode) {
      // total_pages 夹取：删除/批删后总页数收缩时currentPage 越界 → 回退末页防空白
      const totalPages = response.total_pages ?? 1
      if (currentPage.value > totalPages) {
        currentPage.value = Math.max(1, totalPages)
      }
    }
  } catch (error) {
    // 过期响应（含旧错误）：跳过日志与提示，loading 由最新请求负责
    if (!loadSeq.isCurrent(mySeq)) return
    logError(
      'components/componentsdetails/components/DepartmentEmployeeList',
      '加载人员列表失败:',
      error,
    )
    // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
    notifyCallerError(error, '加载人员列表失败')
  } finally {
    // 过期请求不得关闭最新请求的 loading（isLoading 由最新请求的结算负责）
    if (loadSeq.isCurrent(mySeq)) {
      isLoading.value = false
    }
  }
}

/**
 * 重置筛选条件
 * 切换部门时调用，清空筛选状态并重置分页
 * 同时清空选择状态，避免跨部门选择残留
 * 确保用户切换部门后看到该部门的全部人员
 */
const resetFilters = () => {
  filterStatus.value = ''
  currentPage.value = 1
  // 清空批量选择状态（切换部门后原选择数据已失效）
  tableRef.value?.clearSelection()
  selectedRows.value = []
  // [P5-1] 清空旧部门数据：部门 watch 触发加载前即清空，新部门加载失败时
  // 不残留旧部门列表。仅部门 watch（departmentCode/isRoot 变化）经过本函数；
  // handleStatusFilterChange 不经过 → 筛选加载失败保留旧列表不动。
  employeeList.value = []
  employeesCount.value = 0
}

/**
 * 【BF-265 F2】翻页回调（服务端请求 + 清选防跨页批删误删）
 * @param page 新页码（el-pagination current-change 入参）
 */
const handleCurrentChange = (page: number) => {
  currentPage.value = page
  // 跨页选择残留防护：旧页选中行在新页不可见，批删会误删（P1-2）
  tableRef.value?.clearSelection()
  selectedRows.value = []
  loadEmployeeList()
}

/**
 * 【BF-265 F2】改页大小回调（服务端请求 + 回第 1 页 + 清选）
 * @param size 新页容量（el-pagination size-change 入参）
 */
const handleSizeChange = (size: number) => {
  pageSize.value = size
  currentPage.value = 1
  tableRef.value?.clearSelection()
  selectedRows.value = []
  loadEmployeeList()
}

/**
 * 状态筛选变化处理
 * 切换筛选条件时，重新加载列表并重置分页到第一页
 * 确保筛选后从第一页开始查看结果
 */
const handleStatusFilterChange = () => {
  currentPage.value = 1
  // 筛选变更同翻页语义：清选防跨筛选残留（P1-2 同因）
  tableRef.value?.clearSelection()
  selectedRows.value = []
  loadEmployeeList()
}

/**
 * 表格选择变化回调
 * 当用户勾选/取消勾选行时，更新 selectedRows 状态
 * @param rows 当前选中的行数据数组
 */
const handleSelectionChange = (rows: EmployeeExtended[]) => {
  selectedRows.value = rows
}

/**
 * 跳转到新增人员页面（携带当前部门编码）
 */
const handleAddEmployee = () => {
  router.push({
    name: 'DeptUserForm',
    query: { department_code: props.departmentCode },
  })
}

/**
 * 删除人员
 * @param row 要删除的人员数据
 */
const handleDeleteEmployee = async (row: EmployeeExtended) => {
  try {
    await userStore.remove(row.employee_jobcode)
    ElMessage.success('删除成功')
    // 刷新列表
    await loadEmployeeList()
  } catch (error) {
    logError(
      'components/componentsdetails/components/DepartmentEmployeeList',
      '删除人员失败:',
      error,
    )
    // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
    notifyCallerError(error, '删除人员失败')
  }
}

// ===== 排序编辑与批量删除操作（组合式函数，DR-5 物理提取）=====
// 【BF-265 F3】deps 扩展三项：
// - sortModeAvailable: 三条件门控（非根部门 + 无状态筛选 + employeesCount ≤ 100）
// - preloadForSort: 进入排序模式前 page_size=100 不带 status 预载第 1 页（全量在手）
// - restorePageAfterSort: 退出排序模式恢复用户原 pageSize 并重载（page_size=100 为临时加载态）
const {
  isSortMode,
  isSavingSort,
  isBatchDeleting,
  toggleSortMode,
  cancelSortMode,
  moveEmployee,
  saveSortOrder,
  handleBatchDelete,
} = useDepartmentEmployeeActions({
  employeeList,
  selectedRows,
  tableRef,
  userStore,
  userAPI: { batchUpdateSort: userStore.batchUpdateSort },
  loadEmployeeList: async () => {
    await loadEmployeeList()
  },
  sortModeAvailable,
  preloadForSort: async () => {
    // 临时加载态：快照用户原 pageSize/page，page_size=100 第 1 页无 status 预载
    pageSizeBeforeSortMode = pageSize.value
    await loadEmployeeList({ preloadForSortMode: true })
    pageSize.value = SORT_PRELOAD_PAGE_SIZE
    currentPage.value = 1
  },
  restorePageAfterSort: async () => {
    // 退出恢复：用户原 pageSize 重载对应页（受 loadSeq 守卫，见 loadEmployeeList）
    pageSize.value = pageSizeBeforeSortMode
    await loadEmployeeList()
  },
})

/**
 * 跳转到批量导入页面（携带当前部门编码）
 */
const handleBatchImport = () => {
  router.push({
    name: 'DeptUserBatchImport',
    query: { department_code: props.departmentCode },
  })
}

/**
 * 跳转到编辑人员页面
 */
const handleEditEmployee = (row: EmployeeExtended) => {
  router.push({
    name: 'DeptUserForm',
    query: { jobcode: row.employee_jobcode },
  })
}

/**
 * 行点击事件（跳转编辑）
 */
const handleRowClick = (row: EmployeeExtended) => {
  if (!isSortMode.value) {
    handleEditEmployee(row)
  }
}

// ==================== 监听 ====================

/**
 * 监听部门相关属性变化
 * 当部门编码、是否根部门发生变化时：
 * 1. 重置筛选条件（清空状态筛选、重置分页）
 * 2. 重新加载人员列表
 *
 * 【BF-265 P1-4】departmentTree 依赖已删除——根部门聚合改后端 include_descendants
 * 单次请求，不再依赖前端树数据就绪时序（消除树加载竞态：原「树未加载则根部门不加载」
 * 的等待分支整体移除，immediate 即加载）。
 *
 * 设计说明：
 * - 切换部门时重置筛选，避免用户在新部门看到空列表（因为筛选条件可能不匹配）
 * - 保持用户体验一致性：每次切换部门都从"全部"状态开始查看
 */
watch(
  [() => props.departmentCode, () => props.isRoot],
  () => {
    // 重置筛选条件（清空状态筛选、重置分页）
    resetFilters()
    loadEmployeeList()
  },
  { immediate: true },
)
</script>

<style lang="scss" scoped src="./DepartmentEmployeeList.scss"></style>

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
          <el-tag size="small" type="info" class="count-tag"> {{ employeeList.length }} 人 </el-tag>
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

    <!-- 人员表格 -->
    <el-table
      ref="tableRef"
      :data="isSortMode ? employeeList : paginatedData"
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

    <!-- 普通模式：分页 -->
    <div v-else class="pagination-wrapper">
      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="PAGE_SIZE_OPTIONS"
        :total="employeeList.length"
        layout="total, sizes, prev, pager, next"
        background
        size="small"
      />
    </div>
  </el-card>
</template>

<script setup lang="ts">
/**
 * 部门人员列表组件
 *
 * Props:
 *   - departmentCode: 部门编码
 *   - departmentName: 部门名称
 *   - isRoot: 是否为根部门（根部门时加载所有子部门人员）
 *   - departmentTree: 部门树数据（根部门时使用）
 *
 * 数据来源：departmentAPI.getDepartmentEmployeeList()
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
import type { DepartmentTreeNode, DepartmentEmployeeListQueryParams } from '@/types/department'
import { useUserStore } from '@/stores/userStore'
import StatusTag from '@/components/commoncomponents/StatusTag.vue'
import { useDepartmentEmployeeActions } from '@/composables/useDepartmentEmployeeActions'
import { PAGE_SIZE_OPTIONS } from '@/utils/pagination'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'
import { collectSubtreeCodes } from '@/utils/departmentTree'
import { mapWithConcurrency, DEFAULT_CONCURRENCY } from '@/utils/concurrency'
import { createRequestSequence } from '@/utils/requestSequence'

// ==================== Props ====================

interface Props {
  /** 部门编码 */
  departmentCode: string
  /** 部门名称 */
  departmentName: string
  /** 是否为根部门 */
  isRoot?: boolean
  /** 部门树数据（根部门时使用，用于获取所有子部门人员） */
  departmentTree?: DepartmentTreeNode[]
}

const props = withDefaults(defineProps<Props>(), {
  isRoot: false,
  departmentTree: () => [],
})

// ==================== 状态定义 ====================

const router = useRouter()
const userStore = useUserStore()

/** 人员列表（全量，按 sort_order 排序） */
const employeeList = ref<EmployeeExtended[]>([])

/** 加载状态 */
const isLoading = ref(false)

/** 表格组件引用，用于调用 clearSelection 等方法 */
const tableRef = ref<InstanceType<(typeof import('element-plus'))['ElTable']> | null>(null)

/** 当前选中的行数据（批量删除用） */
const selectedRows = ref<EmployeeExtended[]>([])

/** 分页：当前页码 */
const currentPage = ref(1)

/** 分页：每页条数 */
const pageSize = ref(10)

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

/** 分页后的数据 */
const paginatedData = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return employeeList.value.slice(start, start + pageSize.value)
})

// ==================== 方法定义 ====================

// ==================== 请求序号守卫 ====================

// [第6批 性能①] 仅最新请求的响应可写状态：筛选变化/部门切换重放请求时，
// 旧响应（含旧错误与旧 loading 关闭）迟到不得覆盖新结果。范式同 usePagedList [M-14]，
// 生命周期归本组件（onBeforeUnmount 失效化，DepartmentManagement 非 keep-alive 已核实）。
const loadSeq = createRequestSequence()
onBeforeUnmount(() => loadSeq.invalidate())

/**
 * 加载部门人员列表
 * 通过 Store 层获取数据（而非直接调用 API），统一数据访问入口
 * Store 层已处理排序和数组类型安全
 *
 * 特殊处理：根部门（isRoot=true）时，递归获取所有子部门的人员
 * [第6批 性能①] 编码收集收口 utils/departmentTree::collectSubtreeCodes（A-67 双实现消除）；
 * 并发拉取经 mapWithConcurrency 限流 DEFAULT_CONCURRENCY（原 Promise.all 无上限，
 * 部门 50+ 首屏并发 50+ 请求占满浏览器连接）。fail-fast 语义 = 现状 Promise.all，
 * 本批不改（单部门失败仍整批抛出，由下方 catch 统一提示）。
 *
 * 筛选功能：
 * - 根据 filterStatus 值筛选人员状态
 * - 空字符串表示显示全部人员
 * - 筛选条件通过 queryParams 传递给后端 API
 */
const loadEmployeeList = async () => {
  const mySeq = loadSeq.next()
  try {
    isLoading.value = true

    // 构建查询参数，根据筛选状态添加 status 条件
    const queryParams: DepartmentEmployeeListQueryParams = {}
    if (filterStatus.value) {
      queryParams.status = filterStatus.value
    }

    if (props.isRoot && props.departmentTree.length > 0) {
      // 根部门：获取所有子部门的人员（编码收集单源 + 并发限流）
      const allCodes = props.departmentTree.flatMap((node) => collectSubtreeCodes(node))
      const allEmployees = await mapWithConcurrency(allCodes, DEFAULT_CONCURRENCY, (code) =>
        getDepartmentEmployees(code, queryParams),
      )
      // 过期响应：被更新请求取代，跳过状态写回（A 在途切 B，B 先回 A 后回 → 列表 = B）
      if (!loadSeq.isCurrent(mySeq)) return
      // 合并所有人员并去重（根据 employee_jobcode）
      const employeeMap = new Map<string, EmployeeExtended>()
      allEmployees.flat().forEach((emp) => {
        employeeMap.set(emp.employee_jobcode, emp)
      })
      employeeList.value = Array.from(employeeMap.values())
    } else {
      const employees = await getDepartmentEmployees(props.departmentCode, queryParams)
      if (!loadSeq.isCurrent(mySeq)) return
      employeeList.value = employees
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
  // 不残留旧部门列表（fail-fast 语义保持：单部门失败整批抛出，列表 = 空）。
  // 仅部门 watch（departmentCode/isRoot/departmentTree 变化）经过本函数；
  // handleStatusFilterChange 不经过 → 筛选加载失败保留旧列表不动。
  employeeList.value = []
}

/**
 * 状态筛选变化处理
 * 切换筛选条件时，重新加载列表并重置分页到第一页
 * 确保筛选后从第一页开始查看结果
 */
const handleStatusFilterChange = () => {
  currentPage.value = 1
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
  loadEmployeeList,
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
 * 当部门编码、是否根部门、部门树发生变化时：
 * 1. 重置筛选条件（清空状态筛选、重置分页）
 * 2. 重新加载人员列表
 *
 * 设计说明：
 * - 切换部门时重置筛选，避免用户在新部门看到空列表（因为筛选条件可能不匹配）
 * - 保持用户体验一致性：每次切换部门都从"全部"状态开始查看
 */
watch(
  [() => props.departmentCode, () => props.isRoot, () => props.departmentTree],
  () => {
    // 重置筛选条件（清空状态筛选、重置分页）
    resetFilters()
    // 根目录时，确保 departmentTree 已加载（有数据）
    const treeNotEmpty = props.departmentTree && props.departmentTree.length > 0
    if (props.isRoot && treeNotEmpty) {
      loadEmployeeList()
    } else if (!props.isRoot) {
      loadEmployeeList()
    }
  },
  { immediate: true },
)
</script>

<style lang="scss" scoped src="./DepartmentEmployeeList.scss"></style>

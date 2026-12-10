/**
 * @file 员工管理 Store，基于 createEntityStore 工厂创建，含表单校验辅助函数与模糊搜索/批量排序扩展方法
 * @module stores/userStore
 * @exports
 *   - useUserStore: 员工管理状态 Store（含 getFuzzySearch、batchUpdateSort 扩展方法）
 *   - batchCreateUsers: 批量创建员工（员工批量导入数据访问入口）
 * @callers
 *   - components/componentsdetails/UserDetails.vue
 *   - components/componentsdetails/detils/AssetForm.vue
 *   - components/componentsdetails/detils/UserForm.vue
 *   - components/componentsdetails/detils/UserBatchImport.vue
 *   - components/componentsdetails/detils/OutAssetBasicDetails.vue
 *   - components/componentsdetails/detils/RecycleAssetForm.vue
 *   - components/componentsdetails/detils/RecycleAssetBasicDetails.vue
 *   - components/componentsdetails/components/DepartmentEmployeeList.vue
 * @dependsOn
 *   - api/user: 员工 API 接口
 *   - stores/createEntityStore: 实体 Store 工厂
 *   - types/user: 员工相关类型定义
 */
import { ref, type Ref } from 'vue'
import { createEntityStore, withPaginationDefaults } from '@/stores/createEntityStore'
import { userAPI } from '@/api/user'
import type {
  EmployeeExtended,
  EmployeeCreateForm,
  EmployeeUpdateForm,
  EmployeeListResponse,
} from '@/types/user'
import type { PaginationQuery, EntityStore } from '@/stores/createEntityStore'
import { EmployeeStatus } from '@/types/user'
import { ElMessage } from 'element-plus'
import type { EmployeeBatchCreateResult } from '@/api/user'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'

export type { EmployeeBatchCreateResult } from '@/api/user'

/**
 * 员工列表当前搜索词（模块级单一事实来源，BF-047）
 *
 * 【为什么放在 store 而不是组件内 ref】导出的取行口径必须与用户当前看到的
 * 列表一致，而搜索词由 SmartListContainer 内部持有、组件侧取不到。放在
 * 模块级可让「写」（UserDetails.vue 监听搜索态）与「读」（useUserExcelExport
 * 转发导出参数）共享同一份状态，DR-1：搜索词只解析一次。
 *
 * 【写入来源】唯一入口是 usePaginationSearchState 的 onSearchStateChange 回调
 * （含清空搜索态），故不需各页面自建 watch 镜像。
 *
 * 【与 total 的关系】搜索态下 onSearchStateChange 在**请求发出前**回调，
 * 而 pagination.total 由搜索响应的 updateTotal 在**响应回来后**回写为搜索
 * 结果总数。故导出时读到的 total 已是搜索结果总数，导出提示条数与实际导出
 * 行数天然一致（不存在"提示 N 条、导出 M 条"的错位）。
 */
const currentKeyword = ref('')

/** 读取员工列表当前搜索词（只读，外部不可直接改写） */
export const useUserCurrentKeyword = (): Readonly<Ref<string>> => currentKeyword

/**
 * 设置员工列表当前搜索词
 * @param keyword 搜索词；空串/纯空白表示回到普通列表态
 */
export const setUserCurrentKeyword = (keyword: string): void => {
  currentKeyword.value = keyword.trim()
}

/**
 * 批量创建员工
 * 统一数据访问入口，供员工批量导入复用
 * @param items 待创建的员工列表
 * @returns 批量创建结果（含成功/失败明细）
 */
export const batchCreateUsers = (
  items: EmployeeCreateForm[],
): Promise<EmployeeBatchCreateResult> => {
  return userAPI.batchCreateUsers(items)
}

/**
 * 员工 Store 接口（含模糊搜索/批量排序扩展方法）
 * 继承自 EntityStore<EmployeeExtended, PaginationQuery>
 */
interface UserExtendedStore extends EntityStore<EmployeeExtended, PaginationQuery> {
  /**
   * 全局模糊搜索员工（通讯录/员工列表搜索用）
   * @param params 搜索参数（keyword 必填）
   * @returns 员工列表响应（含 count/results）
   */
  getFuzzySearch: (params: {
    keyword: string
    department_code?: string
    /** [P4/D-1] 员工状态筛选（后端 /users/employees/search/ 经 _filtered_employee_queryset 已支持） */
    employee_status?: string
    page?: number
    page_size?: number
  }) => Promise<EmployeeListResponse>

  /**
   * 批量更新员工排序
   * @param sortData 排序数据列表 { employee_jobcode, sort_order }
   * @returns 更新后的员工列表
   */
  batchUpdateSort: (
    sortData: { employee_jobcode: string; sort_order: number }[],
  ) => Promise<EmployeeExtended[]>
}

/**
 * 辅助函数：确保创建数据符合 EmployeeCreateForm
 * @param data 输入数据
 * @returns 符合要求的创建表单数据
 */
const ensureEmployeeCreateForm = (data: Partial<EmployeeExtended>): EmployeeCreateForm => {
  const requiredFields: (keyof EmployeeCreateForm)[] = [
    'employee_jobcode',
    'employee_name',
    'employee_status',
    'employee_phone',
    'employee_location',
    'employee_department_code',
  ]

  for (const field of requiredFields) {
    if (data[field] == null || data[field] === '') {
      throw new Error(`${field} 不能为空`)
    }
  }

  const validStatus = String(data.employee_status)
  if (!Object.values(EmployeeStatus).includes(validStatus as EmployeeStatus)) {
    throw new Error(`员工状态【${data.employee_status}】不合法（仅支持：active/left/retirement）`)
  }

  return {
    employee_jobcode: data.employee_jobcode!.trim(),
    employee_name: data.employee_name!.trim(),
    employee_status: validStatus as EmployeeStatus,
    employee_phone: data.employee_phone!.trim(),
    employee_location: data.employee_location!.trim(),
    employee_department_code: data.employee_department_code!.trim(),
    employee_description: data.employee_description?.trim() || null,
    // 排序顺序：可选字段，未填时默认传 0（与后端默认值一致）
    sort_order: data.sort_order ?? 0,
  }
}

/** 校验并归一员工状态；非法则抛错，合法则返回归一值 */
const normalizeEmployeeStatus = (raw: unknown, label: string): EmployeeStatus => {
  const validStatus = String(raw)
  if (Object.values(EmployeeStatus).includes(validStatus as EmployeeStatus)) {
    return validStatus as EmployeeStatus
  }
  throw new Error(`员工状态【${raw}】${label}`)
}

/** 逐字段 trim 并写入 ensureData（仅当源值存在时） */
const applyTrimmedField = <K extends keyof EmployeeUpdateForm>(
  ensureData: EmployeeUpdateForm,
  data: Partial<EmployeeExtended>,
  key: K,
) => {
  const value = data[key as keyof EmployeeExtended]
  if (value) {
    ;(ensureData as unknown as Record<string, unknown>)[key] =
      typeof value === 'string' ? value.trim() : value
  }
}

/**
 * 辅助函数：确保更新数据合规
 * @param data 输入数据
 * @returns 符合要求的更新表单数据
 */
const ensureEmployeeUpdateForm = (data: Partial<EmployeeExtended>): EmployeeUpdateForm => {
  const ensureData: EmployeeUpdateForm = {} as EmployeeUpdateForm

  applyTrimmedField(ensureData, data, 'employee_jobcode')
  applyTrimmedField(ensureData, data, 'employee_name')
  if (data.employee_status) {
    ensureData.employee_status = normalizeEmployeeStatus(data.employee_status, '不合法')
  }
  applyTrimmedField(ensureData, data, 'employee_phone')
  applyTrimmedField(ensureData, data, 'employee_location')
  if (data.employee_description !== undefined) {
    ensureData.employee_description = data.employee_description?.trim() || null
  }
  applyTrimmedField(ensureData, data, 'employee_department_code')
  // 排序顺序：可选字段，有值则透传，无值则不传（保持后端原值）
  if (data.sort_order !== undefined) ensureData.sort_order = data.sort_order

  return ensureData
}

/**
 * 员工 Store
 */
const baseUserStoreDef = createEntityStore<EmployeeExtended, PaginationQuery>('user', {
  idKey: 'employee_jobcode',
  nameField: 'employee_name',
  displayName: '员工',
  api: {
    getList: async (params?: PaginationQuery) => {
      const safeParams = withPaginationDefaults(params)
      const response = await userAPI.getUserList(safeParams)
      return {
        count: response.count,
        results: response.results as EmployeeExtended[],
      }
    },
    getById: async (employee_jobcode: string) => {
      const response = await userAPI.getUserByCode(employee_jobcode)
      return response
    },
    getByName: async (name: string) => {
      const response = await userAPI.getUserByName(name)
      return response.results as EmployeeExtended[]
    },
    create: (data) => userAPI.createUser(ensureEmployeeCreateForm(data)),
    update: (data) => {
      if (!data.employee_jobcode) throw new Error('更新员工失败：工号不能为空')
      return userAPI.updateUser(ensureEmployeeUpdateForm(data))
    },
    delete: (employee_jobcode: string) => {
      if (!employee_jobcode) throw new Error('删除员工失败：工号不能为空')
      return userAPI.deleteUser(employee_jobcode)
    },
    batchDelete: (codes) => userAPI.batchDeleteUsers(codes),
  },
  message: ElMessage,
  idToString: (id) => String(id),
  autoSync: true,
  enablePagination: true,
  defaultPageSize: DEFAULT_PAGE_SIZE,
  enableCache: false,
  cacheTTL: 5 * 60 * 1000,
})

/**
 * 使用员工管理 Store（含模糊搜索/批量排序扩展方法）
 * @returns UserExtendedStore 实例
 */
export const useUserStore = (): UserExtendedStore => {
  const store = baseUserStoreDef()

  if (!('getFuzzySearch' in store)) {
    const extendedStore = store as unknown as UserExtendedStore

    /**
     * 全局模糊搜索员工
     * 代理 userAPI.getFuzzySearch（通讯录/员工列表搜索数据源）
     */
    extendedStore.getFuzzySearch = async (params: {
      keyword: string
      department_code?: string
      employee_status?: string
      page?: number
      page_size?: number
    }) => {
      return userAPI.getFuzzySearch(params)
    }

    /**
     * 批量更新员工排序
     * 代理 userAPI.batchUpdateSort（部门人员列表排序保存）
     */
    extendedStore.batchUpdateSort = async (
      sortData: { employee_jobcode: string; sort_order: number }[],
    ) => {
      return userAPI.batchUpdateSort(sortData)
    }

    return extendedStore
  }

  return store as unknown as UserExtendedStore
}

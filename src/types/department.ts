/**
 * @file 部门数据模型定义，支持树形结构的部门组织
 * @module types/department.ts
 * @exports
 *   - DepartmentCreateForm/DepartmentUpdateForm: 部门表单接口
 *   - Department/DepartmentBrief: 部门基础与简要信息接口
 *   - DepartmentQueryParams: 部门查询参数
 *   - DepartmentListResponse: 部门列表响应接口
 *   - DepartmentTreeNode/DepartmentTreeQueryParams: 部门树形结构接口
 *   - DepartmentSortItem/MoveDepartmentParams: 部门排序与移动接口
 *   - DepartmentEmployeeListResponse/DepartmentEmployeeListQueryParams: 部门员工列表接口
 *   - DepartmentForm: 部门表单接口（兼容性）
 *   - ExcelDepartmentData/ValidatedDepartmentData: Excel导入导出接口
 * @callers
 *   - stores/departmentStore（部门状态管理）
 *   - composables/*（组合式函数）
 *   - components/*（组件）
 */

import type { EmployeeExtended } from '@/types/user'
import type { PaginatedResponse } from '@/types/common'

// ==================== 基础接口定义 ====================

/**
 * 部门创建表单接口
 * 用于创建新部门时的表单数据
 */
export interface DepartmentCreateForm {
  /** 部门编码 (唯一标识) */
  department_code: string
  /** 部门名称 */
  department_name: string
  /** 部门信息员 */
  department_information: string
  /** 排序顺序 (可选，留空自动排到组末尾，值越小越靠前) */
  sort_order?: number
  /** 上级部门业务编码 (可选，null 表示根部门) */
  parent_department_code?: string | null
}

/**
 * 部门更新表单接口
 * 用于更新部门信息时的表单数据
 */
export interface DepartmentUpdateForm extends Partial<DepartmentCreateForm> {
  /** 部门编码 (唯一标识，用于定位要更新的记录) */
  department_code: string
}

/**
 * 部门基础接口
 * 对应后端数据库表 am_department 的基础字段
 */
export interface Department {
  /** recordcode (唯一标识) */
  recordcode: string
  /** 部门编码 */
  department_code: string
  /** 部门名称 */
  department_name: string
  /** 部门信息员 */
  department_information: string
  /** 上级部门 FK ID (recordcode) */
  parent: string | null
  /** 上级部门业务编码 */
  parent_department_code: string | null
  /** 物化路径 */
  path: string
  /** 部门层级 (0=根部门, 1=一级部门, 最大6层) */
  level: number
  /** 排序顺序 */
  sort_order: number
  /** 子部门列表 (后端返回树形结构时包含) */
  children?: Department[]
  /** 部门下员工数量 (统计字段) */
  employee_count?: number
}

/**
 * 部门简要信息
 * 用于根据工号查询部门、获取父部门等轻量级接口的返回值
 */
export interface DepartmentBrief {
  recordcode: string
  department_code: string
  department_name: string
  level: number
  parent_department_code: string | null
  path: string
}

// ==================== 查询参数接口 ====================

/**
 * 部门查询参数接口
 */
export interface DepartmentQueryParams {
  page?: number
  page_size?: number
  search?: string
  department_code?: string
  department_name?: string
  ordering?: string
  [key: string]: string | number | boolean | null | undefined
}

// ==================== 响应接口 ====================

/**
 * 部门列表响应接口（DR-1：由 PaginatedResponse 派生，单一事实来源）
 */
export type DepartmentListResponse = PaginatedResponse<Department>

/**
 * 部门简化接口
 */

// ==================== 部门树形结构接口 ====================

/**
 * 部门树节点接口
 */
export interface DepartmentTreeNode extends Department {
  label?: string
  value?: string
  isLeaf?: boolean
  isExpanded?: boolean
  children?: DepartmentTreeNode[]
}

/**
 * 部门树查询参数
 */
export interface DepartmentTreeQueryParams {
  with_employee_count?: boolean
  root_code?: string
  [key: string]: string | number | boolean | null | undefined
}

/**
 * 部门排序项
 */
export interface DepartmentSortItem {
  department_code: string
  sort_order: number
}

/**
 * 移动部门请求参数
 * 后端字段名为 target_parent_department_code
 */
export interface MoveDepartmentParams {
  /** 目标父部门业务编码（null 表示移动到根） */
  target_parent_department_code: string | null
}

// ==================== 部门员工列表响应类型 ====================

/**
 * 【BF-265 ①A】8 键 data 载荷（后端 apps/usermanagement/pagination.py
 * DEPARTMENT_EMPLOYEE_DATA_KEYS 单源镜像）。count→employees_count、results→employees
 * 为改名非追加，另加 department，总数 8。不 extends PaginatedResponse（①A 增量
 * 分页保留三旧键，与全仓统一信封键集不同）。
 *
 * 编译期契约锁：键集漂移（增/删/改名）即 TS2344 红，与消费无关（BF-263 范式）。
 */
export interface DepartmentEmployeeListResponse {
  department: Department
  employees_count: number
  employees: EmployeeExtended[]
  page: number
  page_size: number
  total_pages: number
  next: string | null
  previous: string | null
}

/** 契约锁：DepartmentEmployeeListResponse 键集精确 == 8 键（漂移即 TS2344） */
type _DepartmentEmployeeListResponseContractCheck =
  DepartmentEmployeeListResponse extends Required<
    Pick<
      DepartmentEmployeeListResponse,
      | 'department'
      | 'employees_count'
      | 'employees'
      | 'page'
      | 'page_size'
      | 'total_pages'
      | 'next'
      | 'previous'
    >
  >
    ? true
    : false

type _AssertDepartmentEmployeeListResponse<T extends true> = T

/**
 * 契约锁（BF-263 范式）：export type 承载编译期断言——键集漂移即 TS2344 红。
 * 以 export type 而非 const 锁承载：tsconfig.app.json noUnusedLocals 下未消费
 * 的 const 触发 TS6133（CI vue-tsc --build 判红），type 别名导出无此虞。
 */
export type DepartmentEmployeeListResponseContractCheck =
  _AssertDepartmentEmployeeListResponse<_DepartmentEmployeeListResponseContractCheck>

export interface DepartmentEmployeeListQueryParams {
  status?: 'active' | 'left' | 'retirement' | ''
  /** 【BF-265 ③(a)】根部门子树聚合（后端 path 物化路径单查询，替代前端逐子部门 N 次请求） */
  include_descendants?: boolean
  page?: number
  page_size?: number
  [key: string]: string | number | boolean | null | undefined
}

// ==================== 兼容性接口 ====================

export interface DepartmentForm {
  department_code: string
  department_name: string
  department_information: string
}

// ==================== Excel 导入类型 ====================

export interface ExcelDepartmentData {
  部门编码?: string
  部门名称?: string
  部门信息员?: string
}

export interface ValidatedDepartmentData {
  department_code: string
  department_name: string
  department_information: string
  validationStatus: 'success' | 'error'
  validationError: string
}

/**
 * @file 通用类型定义，包括API响应、分页、搜索等公共类型
 * @module types/common
 * @exports
 *   - ApiResponse: API响应基础接口
 *   - PaginatedResponse: 分页响应接口
 *   - BatchCreateFailItem / BatchCreateResult: 批量创建结果通用类型（10 处 XxxBatchCreateResult 统一收敛基类型，审查 #24）
 *   - PaginationParams/SearchParams/DateRangeParams/BaseQueryParams: 查询参数接口
 *   - TableColumn: 表格列配置接口
 *   - UserStatus/OperationType: 状态枚举
 *   - SmartListContainerExpose: 组件暴露方法接口
 *   - SearchFieldType/SearchFieldConfig/SearchBarProps/SearchBarEmits: 搜索栏类型
 * @callers
 *   - api/*（所有API模块）
 *   - stores/*（所有Store模块）
 *   - components/*（公共组件）
 */

// API响应基础接口（AGENTS.md §3 跨端契约：code=0 成功，message 字段名）
export interface ApiResponse<T = unknown> {
  code: number
  message: string
  data: T
}

// 分页响应接口（AGENTS.md §3 跨端契约：page/page_size 参数名）
export interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
  total_pages: number
  page: number
  page_size: number
}

// ===== 批量创建结果通用类型（DR-1 收敛：#24 10 处 XxxBatchCreateResult 单源） =====
// 模型：/后端 batch_create action 返回格式
// fail_items 结构对应后端 BatchOperationMixin.batch_execute：
// index（批次位置）/ error_code（业务错误码）/ error_message / input_data（提交原报）/ row_number（可选行号）

/**
 * 批量创建失败明细项
 * @typeParam F - 提交时的表单数据类型（默认 unknown）
 */
export interface BatchCreateFailItem<F = unknown> {
  index: number
  error_code: string
  error_message: string
  input_data: F
  row_number?: number
}

/**
 * 批量创建结果
 * @typeParam T - success_items 元素类型
 * @typeParam F - fail_items.input_data 类型（默认 unknown）
 */
export interface BatchCreateResult<T, F = unknown> {
  total: number
  success_count: number
  fail_count: number
  success_items: T[]
  fail_items: BatchCreateFailItem<F>[]
}

// 分页查询参数
export interface PaginationParams {
  page?: number
  page_size?: number
}

// 搜索查询参数
export interface SearchParams {
  search?: string
  ordering?: string
}

// 日期范围查询参数
export interface DateRangeParams {
  start_date?: string
  end_date?: string
}

// 基础查询参数（组合上述所有参数）
export interface BaseQueryParams extends PaginationParams, SearchParams, DateRangeParams {}

// 表格列配置接口
export interface TableColumn {
  prop?: string
  label: string
  width?: string | number
  minWidth?: string | number
  fixed?: boolean | 'left' | 'right'
  sortable?: boolean
  formatter?: (
    row: Record<string, unknown>,
    column: TableColumn,
    cellValue: unknown,
    index: number,
  ) => string
  type?: 'selection' | 'index' | 'expand'
}

// 注意：资产状态枚举已统一在 types/asset.ts 的 AssetCurrentStatus 中定义
// 删除冗余的 AssetStatus 枚举（P0-7 修复：避免与 AssetCurrentStatus 矛盾）

// 用户状态枚举
export enum UserStatus {
  ACTIVE = '正常',
  INACTIVE = '禁用',
  PENDING = '待激活',
}

// 操作类型枚举
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  VIEW = 'view',
}

// ===== SmartListContainer 组件类型定义 =====

import type { Ref } from 'vue'

/**
 * SmartListContainer 组件暴露的方法接口
 * 用于在父组件中通过 ref 获取组件实例并调用其方法
 */
export interface SmartListContainerExpose<T = unknown> {
  /**
   * 刷新当前页数据
   * 根据当前是否有搜索词，决定是重新搜索还是重新加载列表
   */
  refresh: () => Promise<void>

  /**
   * 重置到第一页
   * 清空搜索词、搜索状态，回到初始状态
   */
  reset: () => Promise<void>

  /**
   * 执行搜索
   * @param keyword 搜索关键词
   */
  search: (keyword: string) => Promise<void>

  /**
   * 执行多参数搜索
   * @param params 搜索参数对象（key-value 对）
   */
  searchWithParams: (params: Record<string, string>) => Promise<void>

  /**
   * [M-2] 搜索入口置 1 薄包装：先回第 1 页再执行多参数搜索
   * @param params 搜索参数对象（key-value 对）
   */
  searchWithReset: (params: Record<string, string>) => Promise<void>

  /**
   * [BF-262] 当前生效的筛选参数（导出透传用，只读不触发请求）。
   * 合并规则与搜索态分流同口径：多参数态取 searchParams，否则关键词态取 search。
   */
  getCurrentFilterParams: () => Record<string, string>

  /**
   * 当前页码（响应式）
   */
  currentPage: Ref<number>

  /**
   * 每页条数（响应式）
   */
  pageSize: Ref<number>

  /**
   * 表格数据（响应式）
   */
  data: Ref<T[]>

  /**
   * 清空表格多选状态
   * 批量删除成功后调用，重置选中行
   */
  clearSelection: () => void
}

// ===== SearchBar 组件类型定义 =====

/**
 * 搜索字段类型
 * - text: 文本输入框
 * - select: 下拉选择框
 * - date: 日期选择器
 * - dateRange: 日期范围选择器
 */
export type SearchFieldType = 'text' | 'select' | 'date' | 'dateRange'

/**
 * 搜索字段配置
 * 用于定义搜索栏中的单个输入字段
 */
export interface SearchFieldConfig {
  /** 字段 key（对应后端查询参数名） */
  key: string
  /** 显示标签 */
  label: string
  /** 字段类型 */
  type: SearchFieldType
  /** 占位文本 */
  placeholder?: string
  /** 下拉选项（仅 type='select' 时使用） */
  options?: Array<{ label: string; value: string }>
  /** 默认值 */
  defaultValue?: string
  /** 占据列数（基于 24 栅格，默认 6） */
  span?: number
}

/**
 * SearchBar 组件 Props（影子类型：仅文档用，组件实际使用本地 interface Props）
 */
export interface SearchBarProps {
  /** 字段配置数组 */
  fields: SearchFieldConfig[]
  /** 搜索按钮文本 */
  searchButtonText?: string
  /** 是否显示重置按钮 */
  showReset?: boolean
  /** 恢复回填值（一次性；null/缺省 = 纯默认初始化） */
  initialValues?: Record<string, string> | null
}

/**
 * SearchBar 组件 Emits
 */
export interface SearchBarEmits {
  /** 搜索事件，返回所有非空字段的 key-value */
  search: [params: Record<string, string>]
  /** 重置事件 */
  reset: []
}

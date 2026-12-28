/**
 * @file 通知模块数据模型定义，包括通知类型、优先级、列表响应等类型
 * @module types/notification
 * @exports
 *   - NotificationType: 通知类型
 *   - NotificationPriority: 通知优先级
 *   - NotificationItem: 通知项接口
 *   - NotificationPaginatedData: 通知分页数据接口
 *   - NotificationFilterParams: 通知筛选参数接口
 *   - UnreadCountResponse/MarkReadResponse: 通知操作响应类型（unwrap 后载荷口径）
 *   - MarkReadResponseContractCheck: BF-263 编译期契约锁（MarkReadResponse 严格等于空 object 形态）
 * @callers
 *   - composables/useNotification（通知组合式函数）
 *   - api/notification（通知API）
 *   - components/*（组件）
 */

/** 通知类型 */
export type NotificationType = 'approval' | 'status_change' | 'system'

/** 通知优先级 */
export type NotificationPriority = 'low' | 'medium' | 'high'

/** 通知项 */
export interface NotificationItem {
  id: number
  type: NotificationType
  title: string
  message: string
  priority: NotificationPriority
  is_read: boolean
  related_asset_code: string | null
  related_url: string | null
  created_at: string
}

/** 通知分页数据 */
export interface NotificationPaginatedData {
  results: NotificationItem[]
  count: number
  total_pages: number
  page: number
  page_size: number
}

/** 通知筛选参数 */
export interface NotificationFilterParams {
  is_read?: boolean
  notification_type?: string
  priority?: string
  keyword?: string
  page?: number
  page_size?: number
}

/** 未读数量响应（unwrapResponse 已剥外层信封，此处为载荷形状） */
export interface UnreadCountResponse {
  count: number
}

/**
 * 标记单条已读响应（[BF-263] unwrapResponse 已剥外层信封，unwrap 后载荷为 data 的
 * 空 object {}——后端 success_response 缺省 data → {}，BF-264 基线直证；
 * 历史误声明：完整信封 {code,data,message} → null，均不回写，以本条为准。
 * 编译期契约锁见下方 MarkReadResponseContractCheck）
 */
export type MarkReadResponse = Record<string, never>

/**
 * 全部标记已读响应载荷（[P2/B-2] markAllRead 独立端点，与单条已读分开订正）
 */
export interface MarkAllReadResponse {
  marked_count: number
}

/** 编译期断言辅助：T 非 true 即在实例化处触发 TS2344（零运行时） */
type _Assert<T extends true> = T

/**
 * BF-263 编译期契约锁：MarkReadResponse 严格等于空 object 载荷形态
 * Record<string, never>（后端 success_response 缺省 data → {}，BF-264 基线直证）。
 * 类型漂移即 type-check 红，与是否被消费无关；元组包裹防条件类型分布。
 */
export type MarkReadResponseContractCheck = _Assert<
  [MarkReadResponse] extends [Record<string, never>]
    ? [Record<string, never>] extends [MarkReadResponse]
      ? true
      : false
    : false
>

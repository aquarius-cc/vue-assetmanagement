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
 * 标记单条已读响应（[P2/B-2] unwrapResponse 已剥外层信封，端点 data 为 null——
 * 载荷口径与 UnreadCountResponse 一致；历史误声明为完整信封 {code,data,message}）
 */
export type MarkReadResponse = null

/**
 * 全部标记已读响应载荷（[P2/B-2] markAllRead 独立端点，与单条已读分开订正）
 */
export interface MarkAllReadResponse {
  marked_count: number
}

/**
 * @file 通知 API，提供通知的获取、标记已读等接口
 * @module api/notification
 * @exports
 *   - notificationAPI: 通知 API 对象（包含所有通知相关方法）
 * @callers
 *   - stores/notificationStore: 通知 Store（[S12/B-32] 唯一直调方；composable 与
 *     NotificationList 经 store 转发，不再直调本 API）
 *   - views/NotificationList: 通知列表视图（经 store 间接）
 * @dependsOn
 *   - api/request.ts: 直接使用 get/post/unwrapResponse
 *   - types/notification: 通知相关类型定义
 */
import { get, post, unwrapResponse } from '@/api/request'
import type {
  NotificationItem,
  NotificationPaginatedData,
  NotificationFilterParams,
  UnreadCountResponse,
  MarkReadResponse,
  MarkAllReadResponse,
} from '@/types/notification'

export const notificationAPI = {
  /**
   * 获取当前用户通知列表
   * [P1-02] unwrapResponse 已剥外层信封, 返回裸载荷:
   * 历史数组(兼容) 或分页对象 {count,total_pages,page,page_size,next,previous,results}
   * @param params 查询参数
   * @returns 通知数组或分页对象
   */
  getNotifications: (
    params?: NotificationFilterParams,
  ): Promise<NotificationItem[] | NotificationPaginatedData> => {
    return unwrapResponse(
      get<NotificationItem[] | NotificationPaginatedData>(
        '/notifications/',
        params as Record<string, string | number | boolean | null | undefined>,
      ),
    )
  },

  /**
   * 获取未读通知数量
   * @returns 未读数量
   */
  getUnreadCount: (): Promise<UnreadCountResponse> => {
    return unwrapResponse(get<UnreadCountResponse>('/notifications/unread-count/'))
  },

  /**
   * 标记单条通知为已读
   * [BF-263] unwrap 后载荷为 data 的空 object {}（后端缺省 data → {}，BF-264 基线直证；
   * 历史「端点 data 为 null」注释失真已订正）
   * @param notificationId 通知 ID
   * @returns unwrap 后载荷（端点 data 为空 object {}）
   */
  markRead: (notificationId: number): Promise<MarkReadResponse> => {
    return unwrapResponse(post<MarkReadResponse>(`/notifications/${notificationId}/read/`))
  },

  /**
   * 将当前用户所有未读通知标记为已读
   * [P2/B-2] 返回类型订正：unwrapResponse 已剥信封，实际载荷为 { marked_count }
   * @returns 标记数量
   */
  markAllRead: (): Promise<MarkAllReadResponse> => {
    return unwrapResponse(post<MarkAllReadResponse>('/notifications/read-all/'))
  },
}

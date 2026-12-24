/**
 * @file 通知 Store — 通知列表、分页、未读数、标记已读（B-32/S12 收敛后的唯一实现）
 * @module stores/notificationStore
 * @exports
 *   - useNotificationStore: 通知状态 Store（列表/分页/未读/已读/WS 推送入口）
 * @callers
 *   - composables/useNotification: 通知组合式函数（直调；Bell 间接经其转发）
 *   - views/NotificationList.vue
 * @dependsOn
 *   - api/notification: 通知 REST API
 *   - types/notification: 通知类型定义
 *   - utils/logger: 失败留痕（fetchUnreadCount）
 */
import { defineStore } from 'pinia'
import { ref, reactive } from 'vue'
import { notificationAPI } from '@/api/notification'
import type {
  NotificationItem,
  NotificationFilterParams,
  NotificationPaginatedData,
} from '@/types/notification'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'
import { logError } from '@/utils/logger'
import { createRequestSequence } from '@/utils/requestSequence'

/**
 * fetchNotifications 写回载荷（ADR-002）：
 * - 当前请求成功 → 返回 { results, count }，供 List 适配层取快照；
 * - 过期请求（seq 被更新请求取代，含过期错误）→ 返回 null，供 List skipWrite。
 * 调用方不得原地修改返回的 results（store 内部数组引用）；
 * List 以 [...payload.results] 浅拷贝取快照。
 */
export type NotificationFetchPayload = {
  results: readonly NotificationItem[]
  count: number
} | null

/**
 * 通知 Store（B-32/S12：fetchNotifications 与通知业务状态的唯一实现）
 */
export const useNotificationStore = defineStore('notification', () => {
  /** 通知列表 */
  const notifications = ref<NotificationItem[]>([])
  /** 加载状态 */
  const loading = ref(false)
  /** 未读数量（Bell 角标；markRead/markAllRead/applyNotificationPush 联动） */
  const unreadCount = ref(0)
  /**
   * 列表加载失败态（ADR-002：store 承载、composable 独占写入）。
   * store.fetchNotifications 失败只外抛异常，不写本字段——List 失败不翻 Bell 错误面板。
   */
  const fetchError = ref(false)
  /** 全部已读进行中守卫（防重复提交；List 全读置位 → Bell 按钮短暂 loading） */
  const isMarkingAll = ref(false)
  /** 分页状态 */
  const pagination = reactive({
    page: 1,
    page_size: DEFAULT_PAGE_SIZE,
    total: 0,
  })

  // [M-32] 请求序号：仅最新请求的响应写入状态（范式同 auditLogStore loadDataSeq）
  const listRequestSeq = createRequestSequence()

  /**
   * 获取通知列表（支持分页与筛选参数）
   * [S12/B-32] 唯一实现：成功写 notifications/pagination.total 并返回写回载荷；
   * 过期（含过期错误）返回 null 供 List skipWrite；当前错误外抛——
   * 不写 fetchError、不 toast、不 log（提示与错误态归属 composable，ADR-002）。
   * @param params 查询参数（page/page_size 及筛选条件）
   * @returns 写回载荷；过期请求返回 null
   */
  async function fetchNotifications(
    params?: NotificationFilterParams,
  ): Promise<NotificationFetchPayload> {
    const seq = listRequestSeq.next()
    loading.value = true
    try {
      const data = (await notificationAPI.getNotifications(params)) as unknown as
        | NotificationItem[]
        | NotificationPaginatedData
      if (!listRequestSeq.isCurrent(seq)) return null
      if (Array.isArray(data)) {
        notifications.value = data
        pagination.total = data.length
      } else {
        notifications.value = data.results || []
        pagination.total = data.count || 0
      }
      return { results: notifications.value, count: pagination.total }
    } catch (err) {
      if (!listRequestSeq.isCurrent(seq)) return null // 过期错误吞掉，供 List skipWrite
      throw err // 当前错误外抛；不写 fetchError、不 toast、不 log
    } finally {
      if (listRequestSeq.isCurrent(seq)) loading.value = false
    }
  }

  /**
   * WebSocket 推送入口（[S12/B-32] 替换式，禁 unshift——unshift 会破坏快照隔离语义）
   * 写 store 单例数组（Bell 实例间共享）；未读数 +1。
   * 不改 pagination.total：Bell 不消费 total；List 快照隔离（ADR-002 边界②）。
   * @param item 推送到达的新通知
   */
  function applyNotificationPush(item: NotificationItem) {
    notifications.value = [item, ...notifications.value]
    unreadCount.value++
  }

  /**
   * 从 API 加载未读数量
   * 失败留痕不 toast 不抛（AxiosError 由拦截器提示；MA-21 留痕义务）。
   */
  async function fetchUnreadCount() {
    try {
      unreadCount.value = (await notificationAPI.getUnreadCount()).count
    } catch (err) {
      logError('stores/notificationStore', '获取未读数量失败', err)
    }
  }

  /**
   * 标记单条通知为已读（成功后同步本地状态与未读数）
   * [S12] 已读早返回不打 REST；列表外 ID 仍打 REST、不做本地更新
   * （保 notificationStore.spec 回归锚：视图同引用语义仅限列表内行）。
   * @param notificationId 通知 ID
   */
  async function markRead(notificationId: number) {
    const item = notifications.value.find((n) => n.id === notificationId)
    if (item?.is_read) return
    await notificationAPI.markRead(notificationId)
    if (item) {
      item.is_read = true
      unreadCount.value = Math.max(0, unreadCount.value - 1)
    }
  }

  /**
   * 标记所有通知为已读（成功后同步本地状态；并发守卫防重复提交）
   * [S12] 守卫早退时调用方（List handleMarkAllRead）仍会 refresh()——
   * 窗口极窄，仅一次只读 GET，ADR-002 登记可接受。
   * @returns 标记数量（守卫早退返回 undefined）
   */
  async function markAllRead() {
    if (isMarkingAll.value) return // 并发守卫；List 仍会 refresh()（ADR-002 注记）
    isMarkingAll.value = true
    try {
      const result = await notificationAPI.markAllRead()
      notifications.value.forEach((n) => {
        n.is_read = true
      })
      unreadCount.value = 0
      return result
    } finally {
      isMarkingAll.value = false
    }
  }

  return {
    notifications,
    loading,
    unreadCount,
    fetchError,
    isMarkingAll,
    pagination,
    fetchNotifications,
    applyNotificationPush,
    fetchUnreadCount,
    markRead,
    markAllRead,
  }
})

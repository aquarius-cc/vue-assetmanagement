/**
 * @file WebSocket 实时通知薄适配层（[S12/B-32] store 转发 + WS 连接生命周期）
 * @module composables/useNotification
 * @exports
 *   - useNotification: 通知 composable（连接适配 + store 转发；返回形状与收敛前一致）
 *   - Notification: 通知项类型（re-export，向后兼容）
 * @description
 *   - [S12/B-32 收敛] 数据态与业务方法唯一定义在 notificationStore（ADR-002）：
 *     本层仅保留 WebSocket 连接生命周期（单例/refcount/onMessage 分发）与
 *     fetchError 的独占写入权（store 承载、composable 写入）。
 *   - 连接/心跳/重连职责下沉至 useNotificationConnection（FR-6 拆分，不变）。
 * @callers
 *   - components/commoncomponents/NotificationBell.vue
 * @dependsOn
 *   - composables/useNotificationConnection: WebSocket 连接管理
 *   - stores/notificationStore: 通知数据与业务状态唯一源
 *   - types/notification: 通知类型定义
 * @returns
 *   - useNotification: 通知 composable 函数（返回形状与拆分前一致）
 */
import { onMounted, onUnmounted, effectScope, type EffectScope } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'
import { useNotificationConnection } from '@/composables/useNotificationConnection'
import { useNotificationStore } from '@/stores/notificationStore'
import type { NotificationItem } from '@/types/notification'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'

// 重新导出类型，保持向后兼容
export type { NotificationItem as Notification } from '@/types/notification'

// ==========================================================================
// [M-21] 共享连接单例（仅连接层；[S12] 数据态已收敛 store 单例——Bell 实例间
// 共享同一数组/未读数，连接层仍按消费者 refcount 管理生命周期）
// ==========================================================================
interface SharedNotificationConnection {
  scope: EffectScope
  connection: ReturnType<typeof useNotificationConnection>
  refCount: number
}

let shared: SharedNotificationConnection | null = null

function getSharedConnection(): SharedNotificationConnection {
  if (!shared) {
    // detached scope: 连接层 watch(access_token) 与首个消费者的组件生命周期解耦，
    // 消费者卸载不再使单例失去 token 复位重连能力；scope.stop() 供测试重置
    const scope = effectScope(true)
    const connection = scope.run(() => useNotificationConnection())!
    shared = { scope, connection, refCount: 0 }
  }
  return shared
}

/**
 * [M-21] 仅供测试重置共享连接单例（beforeEach 调用，防跨用例状态污染）。
 * 禁止放宽断言来掩盖状态残留；生产代码不得调用。
 */
export function resetSharedNotificationConnectionForTest() {
  if (shared) {
    shared.scope.stop()
    shared = null
  }
}

export function useNotification() {
  // [S12/B-32] 数据态与业务方法全部来自 store 单例（ADR-002）：
  // storeToRefs 只解构 state（ref 保持响应式），方法直接调 store action
  const store = useNotificationStore()
  const {
    notifications,
    unreadCount,
    loading: isLoading,
    isMarkingAll,
    fetchError,
  } = storeToRefs(store)

  // [M-21] 连接层走模块级单例（同一消费者组共享一条 WebSocket）
  const sharedConn = getSharedConnection()
  const {
    isConnected,
    isConnectionExhausted,
    connect,
    disconnect,
    manualReconnect,
    onMessage,
    offMessage,
    send,
  } = sharedConn.connection

  /**
   * 处理 WebSocket 消息（[S12] 数据写入 store.applyNotificationPush——
   * 替换式、Bell 实例间共享；连接层不持数据）
   */
  function handleWSMessage(data: { type: string; data?: NotificationItem; message?: string }) {
    if (data.type === 'notification' && data.data) {
      store.applyNotificationPush(data.data)
    }
    // 'pong' 与 'connected' 类型的消息忽略
  }

  onMessage(handleWSMessage)

  /**
   * 标记通知为已读（[S12] 经 store.markRead：已读早返回不打 REST，
   * 列表外 ID 仍打 REST；成功后 store 同步本地已读态与未读数）
   * [P2/B-1] REST 为准、本地状态后置：REST 失败不伪造本地已读态；
   * WS 仅作尽力补达，失败不二次弹提示（拦截器已提示）。
   */
  async function markAsRead(notificationId: number): Promise<void> {
    try {
      await store.markRead(notificationId)
    } catch (err) {
      // WS 尽力补达：send 失败（未连接）静默——REST 已失败，不再弹第二次提示
      send({ type: 'mark_read', notification_id: notificationId })
      notifyCallerError(err, '标记已读失败')
    }
  }

  /**
   * 全部标记已读（[S12] 守卫与置位由 store.markAllRead 承载——
   * List 全读时 Bell 按钮短暂 loading；本层预检拦截防无谓转发）
   */
  async function markAllAsRead() {
    if (isMarkingAll.value) return // [修复] 防重复点击（store 内还有第二层守卫）
    try {
      await store.markAllRead()
      ElMessage.success('已全部标记为已读') // [修复] 新增成功反馈
    } catch (err) {
      logError('composables/useNotification', '标记全部已读失败:', err)
      // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
      notifyCallerError(err, '标记全部已读失败')
    }
  }

  /**
   * 从 API 加载通知列表（[S12] 转发 store.fetchNotifications）
   * [S12/B-32] fetchError 独占写入权在本层（ADR-002）：store 失败只外抛；
   * 过期请求 store 返回 null 视为成功（不置错、不提示），供 List skipWrite。
   * [P1-02/P2-09] 后端已统一分页信封; unwrapResponse 已剥外层信封, 此处直接消费载荷
   */
  async function fetchNotifications(pageSize = DEFAULT_PAGE_SIZE) {
    fetchError.value = false // [修复] 重置错误状态
    try {
      await store.fetchNotifications({ page_size: pageSize })
    } catch (err) {
      fetchError.value = true // [修复] 设置错误状态（本层独占写入）
      logError('composables/useNotification', '加载通知列表失败:', err)
      // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
      notifyCallerError(err, '加载通知列表失败')
    }
  }

  /**
   * 从 API 加载未读数量（[S12] 转发 store.fetchUnreadCount；
   * 失败留痕在 store 内：logError('stores/notificationStore', ...)，不 toast 不抛）
   */
  async function fetchUnreadCount() {
    await store.fetchUnreadCount()
  }

  // 自动连接（[M-21] 引用计数：0→1 才 connect + fetchUnreadCount（消除重复 REST 调用），
  // 归零才 disconnect——防移动端抽屉关闭误断桌面铃铛的连接）
  onMounted(() => {
    sharedConn.refCount++
    if (sharedConn.refCount === 1) {
      connect()
      store.fetchUnreadCount()
    }
  })

  onUnmounted(() => {
    // [M-21] 卸载必须摘除 handler（offMessage 为唯一注销入口），否则共享单例
    // 上泄漏的 handler 造成重复分发
    offMessage(handleWSMessage)
    sharedConn.refCount--
    if (sharedConn.refCount <= 0) {
      disconnect()
    }
  })

  return {
    notifications,
    unreadCount,
    isConnected,
    isLoading,
    connect,
    disconnect,
    markAsRead,
    markAllAsRead,
    fetchNotifications,
    fetchUnreadCount,
    isMarkingAll, // [修复] 新增
    fetchError, // [修复] 新增
    isConnectionExhausted, // [修复] 新增
    manualReconnect, // [修复] 新增
  }
}

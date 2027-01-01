/**
 * @file WebSocket 通知连接管理（连接建立、心跳保活、断线重连、消息分发）
 * @module composables/useNotificationConnection
 * @exports
 *   - useNotificationConnection: 通知 WebSocket 连接管理 composable
 * @callers
 *   - composables/useNotification: 通知数据管理（聚合连接件）
 * @dependsOn
 *   - utils/tokenObfuscator: Token 解密获取用户工号
 *   - utils/tokenMemory: 内存 access token
 *   - stores/auth: 认证状态 store
 *   - types/notification: 通知类型
 */
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { decodeToken } from '@/utils/tokenObfuscator'
import { getInMemoryAccessToken } from '@/utils/tokenMemory'
import { useAuthStore } from '@/stores/auth'
import { refreshAccessToken } from '@/utils/tokenRefresh'
import { detectAuthChannel } from '@/utils/device'
import { logError } from '@/utils/logger'
import type { NotificationItem } from '@/types/notification'

// 【BF-002 建议1】同源相对路径: dev 经 Vite /ws 代理(5173)转发, 生产经 nginx location /ws/ 转发。
// 消除 ws://127.0.0.1:8000 直连的双 host 结构(cookie 按 host 隔离的潜在坑);
// 特殊/独立部署时可用 VITE_WS_BASE_URL 显式指定完整 ws(s):// 地址。
const WS_BASE_URL = import.meta.env.VITE_WS_BASE_URL || ''

type WSMessage = { type: string; data?: NotificationItem; message?: string }

export function useNotificationConnection() {
  const isConnected = ref(false)
  const isConnectionExhausted = ref(false)

  let ws: WebSocket | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempts = 0
  // [BF-095/I-9①] 主动关闭标志：disconnect 后异步 onclose 不得再 scheduleReconnect 复活
  let intentionallyClosed = false
  const MAX_RECONNECT_ATTEMPTS = 10
  const RECONNECT_DELAY = 3000
  // [P2/B-3] 4401/4403 后的安静单次刷新尝试：每连接周期最多一次（防「连接→4401→
  // 刷新→重连→4401」循环放大）；手动重连/登录 token 变化路径复位
  let authRetryDone = false
  const messageHandlers = new Set<(data: WSMessage) => void>()

  /**
   * 获取当前用户的工号（优先读 authStore，降级读 localStorage）
   * cookie 通道 authInfo 已持久化，store 为单一事实来源（DR-1）
   */
  function getJobcode(): string | null {
    try {
      const authStore = useAuthStore()
      const parsed = authStore.authInfo
      const raw = parsed
        ? { auth_username: parsed.auth_username }
        : (() => {
            const saved = decodeToken('authInfo')
            return saved ? (JSON.parse(saved) as { auth_username?: string }) : null
          })()
      return raw?.auth_username || null
    } catch {
      // ignore
    }
    return null
  }

  /**
   * 获取当前用户的 access token
   * 优先级：内存（cookie 通道）→ authStore（登录/刷新后）→ localStorage（bearer 通道）
   */
  function getAccessToken(): string | null {
    const authStore = useAuthStore()
    return getInMemoryAccessToken() || authStore.access_token || decodeToken('access_token')
  }

  /**
   * 清理 pending 重连定时器（M-22：connect 入口与 scheduleReconnect 共用的唯一清理点，DR-1）
   */
  function clearPendingReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  /**
   * 建立 WebSocket 连接（携带 JWT token 进行认证）
   */
  function connect() {
    // [M-22] 入口先清 pending 重连定时器：断线挂起的重连 timer 若在手动建连后到期，
    // 会打断刚建立的连接再建新 socket（连接 churn + reconnectAttempts 计数污染）
    clearPendingReconnectTimer()

    const jobcode = getJobcode()
    if (!jobcode) return

    const token = getAccessToken()
    if (!token) return

    // [BF-095/I-9②] 入口先关旧连接：防旧 socket 孤儿化（双 onmessage 分发 / 句柄泄漏）
    if (ws) {
      ws.onclose = null
      ws.onerror = null
      ws.close()
      ws = null
    }
    stopHeartbeat()
    intentionallyClosed = false
    authRetryDone = false // [P2/B-3] 新连接周期复位单次刷新尝试标志

    // 【BF-278】jobcode 编码（支持连字符/点号/中文/特殊字符，防路由破坏）
    const url = `${WS_BASE_URL}/ws/notifications/${encodeURIComponent(jobcode)}/`

    ws = new WebSocket(url, [token])

    ws.onopen = () => {
      isConnected.value = true
      reconnectAttempts = 0
      startHeartbeat()
    }

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as WSMessage
        messageHandlers.forEach((handler) => handler(data))
      } catch {
        // ignore parse errors
      }
    }

    ws.onclose = (event) => {
      isConnected.value = false
      stopHeartbeat()
      // [BF-095/I-9①] 主动断开（disconnect）后的异步 onclose 不复活连接
      if (intentionallyClosed) return
      // 4401 无效/过期 token、4403 无权限 → 认证失效，停止自动重连
      if (event.code === 4401 || event.code === 4403) {
        // [P2/B-3] cookie 通道下客户端令牌在内存：旧实现只置 exhausted 等
        // watch(access_token) 变化，而令牌续期可能永不触发 → 无法自愈。补一次
        // 安静的单次刷新尝试（复用 tokenRefresh 单飞锁）：成功 → 清零计数立即
        // 重连；失败才落入「提示重新登录」终态
        if (!authRetryDone) {
          authRetryDone = true
          void (async () => {
            try {
              await refreshAccessToken(detectAuthChannel())
              if (intentionallyClosed) return // 刷新期间用户已主动断开
              reconnectAttempts = 0
              isConnectionExhausted.value = false
              connect()
            } catch (refreshErr) {
              logError('composables/useNotificationConnection', '4401 静默刷新失败', refreshErr)
              isConnectionExhausted.value = true
              ElMessage.warning('实时通知连接已断开，请重新登录')
            }
          })()
          return
        }
        isConnectionExhausted.value = true
        ElMessage.warning('实时通知连接已断开，请重新登录')
        return
      }
      scheduleReconnect()
    }

    ws.onerror = () => {
      isConnected.value = false
    }
  }

  /**
   * 心跳保活
   */
  function startHeartbeat() {
    // [BF-095/I-9③] 先清旧 timer：防 onopen 二次触发时 setInterval 叠加成双心跳
    stopHeartbeat()
    heartbeatTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }))
      }
    }, 30000)
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  /**
   * 断线重连
   */
  function scheduleReconnect() {
    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      isConnectionExhausted.value = true
      ElMessage.warning('实时通知连接已断开，请检查网络或点击重新连接')
      return
    }
    // [M-22] 先清后置：防旧句柄被覆盖丢失后，旧新两个定时器双双到期各建一条连接
    clearPendingReconnectTimer()
    reconnectTimer = setTimeout(
      () => {
        reconnectAttempts++
        connect()
      },
      RECONNECT_DELAY * Math.min(reconnectAttempts + 1, 5),
    )
  }

  const manualReconnect = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    reconnectAttempts = 0
    authRetryDone = false // [P2/B-3] 手动重连复位单次刷新尝试标志
    isConnectionExhausted.value = false
    connect()
  }

  /**
   * 断开连接
   */
  function disconnect() {
    // [BF-095/I-9①] 先置主动关闭标志：随后的 ws.close() 触发的异步 onclose 见此标志直接返回
    intentionallyClosed = true
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    stopHeartbeat()
    if (ws) {
      ws.close()
      ws = null
    }
    isConnected.value = false
  }

  /**
   * 订阅 WebSocket 消息（连接件负责解析分发，订阅方处理业务）
   */
  function onMessage(handler: (data: WSMessage) => void) {
    messageHandlers.add(handler)
  }

  /**
   * [M-21] 注销消息处理器（唯一注销入口，DR-1：不另提供 onMessage 返回 disposer 的第二套 API）
   * 共享连接下单例长存，消费者卸载时必须摘除 handler，否则泄漏 + 重复分发
   */
  function offMessage(handler: (data: WSMessage) => void) {
    messageHandlers.delete(handler)
  }

  /**
   * 通过当前连接发送消息，未连接时静默丢弃
   */
  function send(data: unknown): boolean {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data))
      return true
    }
    return false
  }

  // [BF-095/I-9④] 登录态复位：4401 置 exhausted 后，token 变化（重新登录/静默刷新）时
  // 清零尝试次数并重连。正常续期（exhausted=false）不触发任何连接动作。
  // watch 在组件 setup 上下文创建，随组件卸载自动销毁。
  const authStore = useAuthStore()
  watch(
    () => authStore.access_token,
    (token) => {
      if (!token || !isConnectionExhausted.value) return
      reconnectAttempts = 0
      authRetryDone = false // [P2/B-3] 登录/换号复位单次刷新尝试标志
      isConnectionExhausted.value = false
      connect()
    },
  )

  return {
    isConnected,
    isConnectionExhausted,
    connect,
    disconnect,
    manualReconnect,
    onMessage,
    offMessage,
    send,
  }
}

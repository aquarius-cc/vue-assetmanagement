/**
 * @file Token 刷新核心（双通道 + 单飞 + 跨标签页同步）
 * @module utils/tokenRefresh
 * @exports
 *   - RefreshSessionError: 刷新失败（会话无效）
 *   - MissingRefreshTokenError: 缺少 refresh token（bearer 通道）
 *   - refreshAccessToken: 刷新 access token（按通道分流）
 * @description
 *   - bearer 通道: body 提交 refresh，轮换响应需持久化新 refresh（修复旧 Bug）；
 *     [P1/A-3][R2 订正] 每次尝试前重读存储：服务端轮换成功但响应丢失（客户端超时）时，
 *     新 refresh 未落盘、旧 refresh 已作废——存储中仍是旧值，重读只能拿到同一旧 token，
 *     本模块内无法自救。真实兜底在 src/api/request.ts::handleRefreshFailure 的轮换竞态
 *     宽容重试（用当前 token/Cookie 重放原请求一次，MAX_REFRESH_RETRY_COUNT 上限防无限循环）。
 *   - cookie 通道: 空 body + X-CSRFToken 头，后端从 HttpOnly refresh Cookie 读取，
 *     access 写入内存（JS 无法读 HttpOnly Cookie）
 *   - 单飞: 并发 401 共享同一个刷新 Promise，避免重复刷新触发轮换竞态
 *   - 跨标签页: BroadcastChannel 广播新 token，其他标签页同步更新
 */
import axios from 'axios'
import { BASE_URL, REFRESH_NETWORK_RETRY, REFRESH_RETRY_DELAY, REFRESH_TIMEOUT } from '@/api/config'
import { encodeToken, decodeToken } from '@/utils/tokenObfuscator'
import { getCsrfToken } from '@/utils/csrf'
import { setInMemoryAccessToken } from '@/utils/tokenMemory'
import { generateTraceId } from '@/utils/traceId'
import { syncTraceId } from '@/utils/logger'
import { isTransientError } from '@/utils/requestErrors'
import type { AuthChannel } from '@/utils/device'

/** [M-RC-11] 生成请求 id 并同步会话 trace（裸 axios 链路的单一入口，DR-4） */
function syncWithTrace(): string {
  const rid = generateTraceId()
  syncTraceId(rid)
  return rid
}

export class RefreshSessionError extends Error {}

export class MissingRefreshTokenError extends RefreshSessionError {}

interface RefreshResponse {
  code: number
  message: string
  data: { access: string; refresh?: string }
}

const AUTH_BROADCAST_CHANNEL = 'asset_auth_tokens'

let refreshPromise: Promise<string> | null = null
let broadcastChannel: BroadcastChannel | null = null
let broadcastMessageListener: ((event: MessageEvent) => void) | null = null

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  if (broadcastChannel) return broadcastChannel
  broadcastChannel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL)
  broadcastMessageListener = (event: MessageEvent) => {
    const msg = event.data
    if (!msg || msg.type !== 'access') return
    if (typeof msg.access !== 'string' || !msg.access) return
    setInMemoryAccessToken(msg.access)
    if (msg.channel === 'bearer') {
      encodeToken('access_token', msg.access)
      if (typeof msg.refresh === 'string' && msg.refresh) {
        encodeToken('refresh_token', msg.refresh)
      }
    }
  }
  broadcastChannel.addEventListener('message', broadcastMessageListener)
  return broadcastChannel
}

/** 关闭跨标签页广播通道；下次 getBroadcastChannel 会按需重建（不动 refreshPromise 单飞语义） */
export function cleanupTokenRefreshBroadcastChannel(): void {
  if (broadcastChannel && broadcastMessageListener) {
    broadcastChannel.removeEventListener('message', broadcastMessageListener)
    broadcastChannel.close()
  }
  broadcastChannel = null
  broadcastMessageListener = null
}

function broadcastNewToken(channel: AuthChannel, access: string): void {
  const refresh = channel === 'bearer' ? decodeToken('refresh_token') : undefined
  getBroadcastChannel()?.postMessage({ type: 'access', channel, access, refresh })
}

function parseRefreshResponse(data: RefreshResponse): string {
  if (data.code !== 0) {
    throw new RefreshSessionError(data.message || 'Token 刷新失败')
  }
  const access = data.data?.access
  if (!access) throw new RefreshSessionError('刷新响应缺少 access token')
  return access
}

async function refreshBearer(): Promise<string> {
  let attempt = 0
  for (;;) {
    try {
      // [P1/A-3][R2 订正] 每次尝试前重读存储：服务端轮换成功但响应丢失（客户端超时）时
      // 新 refresh 未落盘、旧 refresh 已作废——存储仍是旧值，重读仅覆盖「其他请求/标签页
      // 已轮换成功并落盘」的竞态窗口；响应丢失场景本模块无法自救，真实兜底为
      // src/api/request.ts::handleRefreshFailure 轮换竞态宽容重试（重放原请求，有重试上限）
      const refreshToken = decodeToken('refresh_token')
      if (!refreshToken) throw new MissingRefreshTokenError('无 refresh_token')
      const response = await axios.post<RefreshResponse>(
        `${BASE_URL}/auth/token/refresh/`,
        { refresh: refreshToken },
        {
          // [M-RC-11] 裸 axios 绕过 api 拦截器，trace 同源须在此显式同步
          headers: {
            'X-Request-ID': syncWithTrace(),
            'X-Requested-With': 'XMLHttpRequest',
          },
          timeout: REFRESH_TIMEOUT,
        },
      )
      const access = parseRefreshResponse(response.data)
      // 轮换修复：ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION 下，
      // 旧 refresh 已作废，必须持久化新 refresh，否则下次刷新直接 400 强退
      if (response.data.data?.refresh) {
        encodeToken('refresh_token', response.data.data.refresh)
      }
      encodeToken('access_token', access)
      return access
    } catch (error) {
      if (isTransientError(error) && attempt < REFRESH_NETWORK_RETRY) {
        await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_DELAY))
        attempt++
        continue
      }
      throw error
    }
  }
}

async function refreshCookie(): Promise<string> {
  let attempt = 0
  for (;;) {
    try {
      const headers: Record<string, string> = {
        'X-Request-ID': syncWithTrace(),
        'X-Requested-With': 'XMLHttpRequest',
      }
      const csrfToken = getCsrfToken()
      if (csrfToken) headers['X-CSRFToken'] = csrfToken
      const response = await axios.post<RefreshResponse>(
        `${BASE_URL}/auth/token/refresh/`,
        undefined,
        { headers, timeout: REFRESH_TIMEOUT, withCredentials: true },
      )
      const access = parseRefreshResponse(response.data)
      setInMemoryAccessToken(access)
      return access
    } catch (error) {
      if (isTransientError(error) && attempt < REFRESH_NETWORK_RETRY) {
        await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_DELAY))
        attempt++
        continue
      }
      throw error
    }
  }
}

/**
 * 刷新 access token（通道感知，并发单飞）
 * @param channel 认证通道
 * @returns 新的 access token
 * @throws RefreshSessionError / MissingRefreshTokenError / AxiosError(瞬时)
 */
export async function refreshAccessToken(channel: AuthChannel): Promise<string> {
  refreshPromise ??= performRefresh(channel)
  return refreshPromise
}

async function performRefresh(channel: AuthChannel): Promise<string> {
  try {
    const access = channel === 'bearer' ? await refreshBearer() : await refreshCookie()
    broadcastNewToken(channel, access)
    return access
  } finally {
    refreshPromise = null
  }
}

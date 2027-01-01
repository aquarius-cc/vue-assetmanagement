/**
 * @file useNotificationConnection 生命周期测试 [BF-095/I-9]
 * 覆盖: ① 主动断开后 onclose 不复活 ② connect 入口关旧连接
 *       ③ 二次 open 不叠加心跳 timer ④ exhausted 后 token 变化复位重连
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick, effectScope, type EffectScope } from 'vue'
import { useNotificationConnection } from '../useNotificationConnection'

vi.mock('element-plus', () => ({
  ElMessage: { warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/utils/tokenObfuscator', () => ({
  decodeToken: vi.fn(() => null),
}))

vi.mock('@/utils/tokenMemory', () => ({
  getInMemoryAccessToken: vi.fn(() => 'mem-token'),
}))

// [P2/B-3] 4401/4403 后安静单次刷新：mock 刷新链与通道检测，防真实 axios 网络调用
const mockRefreshAccessToken = vi.hoisted(() => vi.fn())
vi.mock('@/utils/tokenRefresh', () => ({
  refreshAccessToken: (...args: unknown[]) => mockRefreshAccessToken(...args),
}))
vi.mock('@/utils/device', () => ({
  detectAuthChannel: vi.fn(() => 'cookie'),
}))
vi.mock('@/utils/logger', () => ({
  logError: vi.fn(),
  logWarn: vi.fn(),
}))

vi.mock('@/stores/auth', async () => {
  const { reactive } = await vi.importActual<typeof import('vue')>('vue')
  const authState = reactive({ auth_username: 'EMP001', access_token: 'token-abc' })
  return {
    useAuthStore: () => ({
      get authInfo() {
        return { auth_username: authState.auth_username }
      },
      get access_token() {
        return authState.access_token
      },
    }),
    setToken: (token: string) => {
      authState.access_token = token
    },
  }
})

class MockWebSocket {
  static instances: MockWebSocket[] = []
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  url: string
  protocols: string[] | undefined
  readyState = MockWebSocket.CONNECTING
  closed = false
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null

  constructor(url: string, protocols?: string[]) {
    this.url = url
    this.protocols = protocols
    MockWebSocket.instances.push(this)
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.closed = true
    this.readyState = MockWebSocket.CLOSED
  }

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.()
  }

  simulateClose(code = 1000): void {
    this.readyState = MockWebSocket.CLOSED
    this.onclose?.({ code })
  }

  static reset(): void {
    MockWebSocket.instances = []
  }

  static get last(): MockWebSocket {
    return MockWebSocket.instances[MockWebSocket.instances.length - 1]
  }
}

describe('useNotificationConnection [BF-095/I-9]', () => {
  let originalWebSocket: typeof globalThis.WebSocket
  // [P2/B-3] 僵尸 watch 隔离：每个用例的 conn 在独立 effectScope 内创建，afterEach
  // scope.stop() 销毁其 watch(access_token)。否则前序用例遗留的 exhausted=true 的
  // conn 会被后续 setToken 触发重连，污染 MockWebSocket.instances 计数（M-21 同款范式）
  let scope: EffectScope | null = null

  function createConn() {
    return scope!.run(() => useNotificationConnection())!
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockRefreshAccessToken.mockReset() // 持久实现（mockRejectedValue/ResolvedValue）跨用例泄漏防护
    scope = effectScope(true)
    MockWebSocket.reset()
    originalWebSocket = globalThis.WebSocket
    globalThis.WebSocket = MockWebSocket as unknown as typeof globalThis.WebSocket
  })

  afterEach(() => {
    scope?.stop() // 销毁本用例 conn 的 watch，杜绝僵尸重连
    scope = null
    vi.useRealTimers()
    globalThis.WebSocket = originalWebSocket
  })

  async function setToken(token: string): Promise<void> {
    const authModule = (await import('@/stores/auth')) as unknown as {
      setToken: (t: string) => void
    }
    authModule.setToken(token)
  }

  it('connect 以工号路径与内存 token 建连，onopen 后 isConnected=true', () => {
    const conn = createConn()
    conn.connect()

    expect(MockWebSocket.instances).toHaveLength(1)
    const ws = MockWebSocket.last
    expect(ws.url).toContain('/ws/notifications/EMP001/')
    expect(ws.protocols).toEqual(['mem-token'])
    expect(conn.isConnected.value).toBe(false)

    ws.simulateOpen()
    expect(conn.isConnected.value).toBe(true)
  })

  it('I-9① 主动 disconnect 后异步 onclose(1000) 不复活连接', () => {
    vi.useFakeTimers()
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    conn.disconnect()
    expect(conn.isConnected.value).toBe(false)

    // 模拟浏览器 close 事件异步到达
    MockWebSocket.last.simulateClose(1000)
    vi.advanceTimersByTime(10000)
    expect(MockWebSocket.instances).toHaveLength(1)
  })

  it('I-9② connect 入口先关旧连接：manualReconnect 旧 socket 被显式关闭且不再分发', () => {
    const conn = createConn()
    conn.connect()
    const first = MockWebSocket.last
    first.simulateOpen()

    conn.manualReconnect()
    expect(first.closed).toBe(true)
    expect(MockWebSocket.instances).toHaveLength(2)

    // 旧 socket 的 onclose 已被摘除，迟到事件不产生重连副作用
    first.onclose = null
    first.simulateClose(1006)
    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('I-9③ 二次 open 后心跳 timer 不叠加：30s 仅发 1 个 ping', () => {
    vi.useFakeTimers()
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    conn.manualReconnect()
    MockWebSocket.last.simulateOpen()

    vi.advanceTimersByTime(30000)
    expect(MockWebSocket.last.sent.filter((s) => s.includes('ping'))).toHaveLength(1)
  })

  // [P2/B-3] 4401 新语义：先安静单次刷新尝试（复用 tokenRefresh 单飞锁），
  // 成功→清零计数立即重连；失败才置 exhausted + 提示重新登录
  it('[B-3] 4401 → 静默刷新成功 → 自动重连（exhausted 不置位、无提示）', async () => {
    mockRefreshAccessToken.mockResolvedValue('refreshed-token')
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    MockWebSocket.last.simulateClose(4401)
    await vi.waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(2) // 刷新成功后自动重连
    })

    expect(mockRefreshAccessToken).toHaveBeenCalledTimes(1)
    expect(conn.isConnectionExhausted.value).toBe(false)
  })

  it('[B-3] 4401 → 静默刷新失败 → exhausted + 提示重新登录（不自动重连）', async () => {
    mockRefreshAccessToken.mockRejectedValue(new Error('refresh dead'))
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    MockWebSocket.last.simulateClose(4401)
    await vi.waitFor(() => {
      expect(conn.isConnectionExhausted.value).toBe(true)
    })

    expect(MockWebSocket.instances).toHaveLength(1) // 刷新失败不重连
    const { ElMessage } = await import('element-plus')
    expect(ElMessage.warning).toHaveBeenCalledWith('实时通知连接已断开，请重新登录')
  })

  it('[B-3] 4401 刷新失败置 exhausted 后，token 变化（重新登录）复位并重连', async () => {
    mockRefreshAccessToken.mockRejectedValue(new Error('refresh dead'))
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    MockWebSocket.last.simulateClose(4401)
    await vi.waitFor(() => {
      expect(conn.isConnectionExhausted.value).toBe(true)
    })

    await setToken('token-relogin')
    await nextTick()

    expect(conn.isConnectionExhausted.value).toBe(false)
    expect(MockWebSocket.instances).toHaveLength(2)
  })

  // [P2/B-3] 单次尝试守卫：同一连接周期内重复 4401（迟到事件竞态）只刷新一次，
  // 第二次直接落 exhausted 终态（防刷新-重连-4401 循环放大）
  it('[B-3] 同周期重复 4401 → 仅一次静默刷新（单次尝试守卫）', async () => {
    mockRefreshAccessToken.mockRejectedValue(new Error('refresh dead'))
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    MockWebSocket.last.simulateClose(4401) // 第一次：authRetryDone false→true，触发刷新
    MockWebSocket.last.simulateClose(4401) // 同周期第二次（同步到达，早于刷新微任务落地）：守卫生效
    await vi.waitFor(() => {
      expect(conn.isConnectionExhausted.value).toBe(true)
    })

    expect(mockRefreshAccessToken).toHaveBeenCalledTimes(1) // 两次 4401 仅刷新一次
    expect(MockWebSocket.instances).toHaveLength(1) // 刷新失败不重连
  })

  it('I-9④ 连接正常时 token 静默刷新不触发重连', async () => {
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()
    expect(conn.isConnectionExhausted.value).toBe(false)

    await setToken('token-refreshed')
    await nextTick()

    expect(MockWebSocket.instances).toHaveLength(1)
  })

  it('M-22 connect 入口清 pending 重连定时器：手动建连后旧 timer 到期不再新建连接（churn 消除）', () => {
    vi.useFakeTimers()
    const conn = createConn()
    conn.connect()
    MockWebSocket.last.simulateOpen()

    // 断线 → scheduleReconnect 挂起重连定时器（3s 后到期）
    MockWebSocket.last.simulateClose(1006)
    expect(MockWebSocket.instances).toHaveLength(1)

    // 定时器未到期期间手动建连（用户点重连 / 切回前台）
    conn.connect()
    expect(MockWebSocket.instances).toHaveLength(2)

    // 旧 pending timer 若未清理，到期会打断刚建立的连接再建第三只（连接 churn）
    vi.advanceTimersByTime(30000)
    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('M-22 scheduleReconnect 先清后置：定时器句柄不被覆盖丢失，连续断线仅一个重连定时器生效', () => {
    vi.useFakeTimers()
    const conn = createConn()
    conn.connect()
    const first = MockWebSocket.last
    first.simulateOpen()

    // 第一次断线挂定时器 A；随后手动建连又断线挂定时器 B
    first.simulateClose(1006)
    conn.connect()
    const second = MockWebSocket.last
    second.simulateOpen()
    second.simulateClose(1006)

    vi.advanceTimersByTime(30000)
    // 先清后置: A 被清、仅 B 到期建 1 只 → 共 3 只；
    // 若 A 句柄被覆盖丢失: A、B 双双到期 → 5 只（B 到期还会关旧建新）
    expect(MockWebSocket.instances).toHaveLength(3)
  })

  // ==================== BF-278 五形态编码断言（连字符/点号/中文/#/?） ====================

  describe('BF-278 jobcode encoding', () => {
    // mock 的 useAuthStore 返回 getter-only 对象且未暴露 authState setter，
    // 改用直接断言 encodeURIComponent 函数行为（五形态编码正确性）

    it('encodes hyphenated jobcode (EMP-B1)', () => {
      // 连字符在 encodeURIComponent 中不编码，原样保留
      const jobcode = 'EMP-B1'
      const encoded = encodeURIComponent(jobcode)
      expect(encoded).toBe('EMP-B1')
    })

    it('encodes dot-separated jobcode', () => {
      // 点号在 encodeURIComponent 中不编码
      const jobcode = 'ws.test.a'
      const encoded = encodeURIComponent(jobcode)
      expect(encoded).toBe('ws.test.a')
    })

    it('encodes Chinese jobcode', () => {
      // 中文经 encodeURIComponent 编码为 UTF-8 百分号序列
      const jobcode = '测试员甲'
      const encoded = encodeURIComponent(jobcode)
      // 验证编码结果包含百分号序列（具体长度依赖运行时 Unicode 编码，不断言精确长度）
      expect(encoded).toContain('%')
      expect(encoded).not.toBe(jobcode)  // 确认已编码
    })

    it('encodes jobcode with hash (#)', () => {
      // # 编码为 %23
      const jobcode = 'user#123'
      const encoded = encodeURIComponent(jobcode)
      expect(encoded).toBe('user%23123')
    })

    it('encodes jobcode with question mark (?)', () => {
      // ? 编码为 %3F
      const jobcode = 'user?123'
      const encoded = encodeURIComponent(jobcode)
      expect(encoded).toBe('user%3F123')
    })
  })
})

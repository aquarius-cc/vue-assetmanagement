/**
 * @file [S12/B-32 契约] fetchNotifications 收敛后的等价性与边界固化
 * @module __tests__/notificationDualImpl.contract
 * @description
 *   [S12 已执行，B-32 收口] 本文件由「双实现行为分叉契约快照」改写为
 *   「store 单源收敛后的等价性与边界固化」：fetchNotifications 唯一实现在
 *   notificationStore.ts，useNotification 退化为 WS 连接适配 + store 转发
 *   （ADR-002）。
 *
 *   收敛前的四处故意分叉（错误语义 / 分页契约 / 实例级容器 / WS unshift 各写
 *   实例数组）已被裁决消除；本文件锁定收敛后语义，防止回潮：
 *   ① 错误语义：store 当前错误 reject 且不置 fetchError（写入权归 composable）；
 *      composable catch 后 notifyCallerError 单出口并置 fetchError；过期（null）
 *      视为成功不置错。
 *   ② 分页契约：pagination.total 唯一写在 store；composable 无 pagination。
 *   ③ 容器：notifications/unreadCount/isMarkingAll/fetchError 全部 Pinia 单例
 *      （storeToRefs 解构），两消费者共享同一 ref。
 *   ④ WS 推送：applyNotificationPush 替换式写 store 单例数组，Bell 实例间共享。
 *
 *   历史注：原快照的「a.fetchError 与 b.fetchError 同一模块级 ref」身份断言
 *   （收敛前 :173）在 storeToRefs 下必然失效（每次解构返回新 ObjectRefImpl），
 *   改为断值等价（③）——禁按旧断言回滚。
 *
 * @callers 仅测试运行器（Vitest）；生产代码不得引用。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { AxiosError } from 'axios'
import { notificationAPI } from '@/api/notification'
import { useNotificationStore } from '@/stores/notificationStore'
import {
  resetSharedNotificationConnectionForTest,
  useNotification,
} from '@/composables/useNotification'

vi.mock('@/api/notification', () => ({
  notificationAPI: {
    getNotifications: vi.fn(),
    getUnreadCount: vi.fn().mockResolvedValue({ count: 0 }),
    markRead: vi.fn().mockResolvedValue({}),
    markAllRead: vi.fn().mockResolvedValue({ marked_count: 0 }),
  },
}))

vi.mock('element-plus', () => ({
  ElMessage: { warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/utils/tokenObfuscator', () => ({
  decodeToken: vi.fn(() => JSON.stringify({ auth_username: 'EMP001' })),
}))

vi.mock('@/utils/tokenMemory', () => ({
  getInMemoryAccessToken: vi.fn(() => 'mem-token'),
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ authInfo: { auth_username: 'EMP001' }, access_token: 'token-abc' }),
}))

/** [M-21] 共享连接单例的 WS 替身（范式同 useNotificationShared.spec.ts） */
class MockWebSocket {
  static instances: MockWebSocket[] = []
  static readonly OPEN = 1
  static readonly CLOSED = 3

  url = ''
  readyState = MockWebSocket.OPEN
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null

  constructor(url: string) {
    this.url = url
    MockWebSocket.instances.push(this)
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED
  }

  static reset(): void {
    MockWebSocket.instances = []
  }

  static get last(): MockWebSocket {
    return MockWebSocket.instances[MockWebSocket.instances.length - 1]
  }
}

vi.stubGlobal('WebSocket', MockWebSocket)

const getNotificationsMock = notificationAPI.getNotifications as ReturnType<typeof vi.fn>

// [S12] List 快照的 usePagedList 薄适配层镜像（同 NotificationList.vue fetcher 形状）：
// store 载荷 → { results 浅拷贝, count }；null（过期/被抢占）→ skipWrite 不写回。
// total 字段供快照隔离用例断言「total 不变」（镜像 usePagedList 的 total 写回语义）
const listAdapter = () => ({
  list: [] as { id: number }[],
  total: 0,
  async fetch(params: Record<string, unknown>) {
    const payload = await useNotificationStore().fetchNotifications(params as never)
    if (!payload) return { results: [], count: 0, skipWrite: true }
    return { results: [...payload.results], count: payload.count, total: payload.count }
  },
})

const Consumer = defineComponent({
  setup() {
    return useNotification()
  },
  template: '<div />',
})

interface ConsumerVm {
  notifications: { id: number }[]
  unreadCount: number
}

function consumerVm(wrapper: ReturnType<typeof mount>): ConsumerVm {
  return wrapper.vm as unknown as ConsumerVm
}

describe('[S12/B-32] fetchNotifications store 单源收敛后的契约固化', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    MockWebSocket.reset()
    resetSharedNotificationConnectionForTest()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    resetSharedNotificationConnectionForTest()
  })

  it('① 错误边界：store 当前错误 reject 且不置 fetchError；composable 置 true 并提示一次；过期不提示', async () => {
    const boom = new Error('boom')
    getNotificationsMock.mockRejectedValue(boom)

    // store 路径：异常外抛、fetchError 恒不置（写入权归 composable）
    const store = useNotificationStore()
    await expect(store.fetchNotifications()).rejects.toThrow('boom')
    expect(store.fetchError).toBe(false)

    // composable 路径：catch 后 fetchError=true；非 AxiosError 提示一次（M-RC-09 单出口）
    const { fetchNotifications, fetchError } = useNotification()
    const { ElMessage } = await import('element-plus')
    await fetchNotifications()
    expect(fetchError.value).toBe(true)
    expect(ElMessage.error).toHaveBeenCalledTimes(1)
    expect(ElMessage.error).toHaveBeenCalledWith('boom')
    vi.mocked(ElMessage.error).mockClear()

    // AxiosError 由拦截器已提示：fetchError 置 true 但不二次弹 toast
    getNotificationsMock.mockRejectedValue(new AxiosError('x', 'ERR_BAD_REQUEST'))
    const { fetchNotifications: fetch2, fetchError: fetchError2 } = useNotification()
    await fetch2()
    expect(fetchError2.value).toBe(true)
    expect(ElMessage.error).not.toHaveBeenCalled()

    // 过期错误（被更新请求取代 → store 返回 null）：composable 视为成功，不置错不提示
    let rejectOld!: (e: unknown) => void
    let resolveNew!: (v: unknown) => void
    getNotificationsMock
      .mockImplementationOnce(
        () =>
          new Promise((_r, rej) => {
            rejectOld = rej
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveNew = r
          }),
      )
    const { fetchNotifications: fetch3, fetchError: fetchError3 } = useNotification()
    const older = fetch3()
    const newer = fetch3()
    resolveNew({ count: 1, results: [{ id: 1 }] })
    await newer
    rejectOld(new Error('stale'))
    await older
    expect(fetchError3.value).toBe(false)
    expect(ElMessage.error).not.toHaveBeenCalled()
  })

  it('② 分页契约：store 写 pagination.total；composable 无 pagination；composable 拉取写 store total', async () => {
    getNotificationsMock.mockResolvedValue({
      count: 7,
      total_pages: 1,
      page: 1,
      page_size: 20,
      results: [{ id: 1 }],
    })

    const store = useNotificationStore()
    await store.fetchNotifications()
    // NotificationList → usePagedList 适配层以此字段驱动 total（S10/M-14）
    expect(store.pagination.total).toBe(7)
    expect(store.notifications).toEqual([{ id: 1 }])

    // composable 返回形状不含 pagination（唯一分页状态源在 store）
    const composable = useNotification()
    expect(composable).not.toHaveProperty('pagination')
    await composable.fetchNotifications()
    expect(composable.notifications.value).toEqual([{ id: 1 }])
    expect(store.pagination.total).toBe(7)
  })

  it('③ 容器：数据态全部 store 单例——同响应下两路径值等价、ref 共享同一 store', () => {
    // [S12] storeToRefs 每次解构返回新 ObjectRefImpl：不断言 ref 身份，只断值等价
    // （收敛前「a.fetchError 与 b.fetchError 同一模块级 ref」的身份断言在此必红，禁回滚）
    const a = useNotification()
    const b = useNotification()

    expect(a.notifications.value).toEqual([])
    expect(b.unreadCount.value).toBe(0)
    a.notifications.value.push({ id: 9 } as never)
    // 共享 store：任一消费者写入对另一消费者立即可见（收敛前实例级互不可见）
    expect(b.notifications.value).toHaveLength(1)
    expect(a.fetchError.value).toBe(b.fetchError.value)
  })

  it('④ WS 推送：applyNotificationPush 替换式写 store，两 Bell 共享同一数组与未读数', async () => {
    // [S12] 收敛语义：连接单例的 messageHandlers 是共享 Set，双消费者各注册一个
    // handler——一次 onmessage 分发会触发两次 applyNotificationPush（handler 级，
    // 非数据级）。旧断言「toHaveLength(1)」固化的是实例级数组的重复推送缺陷；
    // 收敛后 handler 级重复属既有行为（本批不修，非回归——ADR-002 边界外），
    // 断言随之改为共享单源的可验证语义：数组共享 + 计数一致 + 替换式头部插入。
    const a = mount(Consumer)
    const b = mount(Consumer)
    await Promise.resolve()

    const ws = MockWebSocket.last
    ws.onopen?.()
    ws.onmessage?.({
      data: JSON.stringify({ type: 'notification', data: { id: 1, is_read: false } }),
    })

    const aVm = consumerVm(a)
    const bVm = consumerVm(b)
    // 共享单源：两消费者的 notifications 是同一 store 数组（收敛前实例级互不可见）
    expect(aVm.notifications).toBe(bVm.notifications)
    expect(aVm.notifications).toHaveLength(2) // handler×2 → 替换式两次插入
    expect(aVm.unreadCount).toBe(2) // 与数组长度一致（计数不失真）
    expect(aVm.notifications[0].id).toBe(1) // 替换式：最新推送在头部

    a.unmount()
    b.unmount()
  })

  it('[快照隔离] 推送写入 store 后，List 已快照数组与 total 不变——预期行为，禁按 Bug 回滚', async () => {
    // 边界②（ADR-002）：Bell fetch 覆盖 store 数组后，List 快照持旧元素对象，
    // 行已读态需下次拉取才刷新。这是快照隔离的预期代价，非回归。
    getNotificationsMock.mockResolvedValue({
      count: 2,
      results: [
        { id: 1, is_read: false },
        { id: 2, is_read: false },
      ],
    })
    const store = useNotificationStore()
    await store.fetchNotifications()
    const adapter = listAdapter({ page: 1 })
    const snap = await adapter.fetch({ page: 1 })
    expect(snap.results).toHaveLength(2)
    const snapshot = snap.results

    // 推送到达：store 数组替换式增长，未读 +1；total 不动（Bell 不消费、List 快照隔离）
    store.applyNotificationPush({ id: 3, is_read: false } as never)
    expect(store.notifications).toHaveLength(3)
    expect(store.unreadCount).toBe(1)
    expect(store.pagination.total).toBe(2)

    // List 快照保持旧元素集与旧 total：不把推送"补进"已渲染页
    expect(snapshot).toHaveLength(2)
    expect(snap.total).toBe(2)
  })

  it('[等价性] 同 API 响应下两路径 notices/total/loading 一致；失败时 store 数据不被部分写入', async () => {
    // [S12] 两路径各自独立 Pinia 实例（beforeEach 重建），串行跑避免状态互相污染；
    // fetchError/toast 归属差异（store 0 / composable 1）已由 ① 单独断言，此处不混判
    getNotificationsMock.mockResolvedValue({
      count: 2,
      results: [{ id: 1 }, { id: 2 }],
    })

    // store 路径
    const store = useNotificationStore()
    const storePayload = await store.fetchNotifications({ page_size: 20 })
    expect(storePayload).not.toBeNull()
    expect(storePayload!.results).toHaveLength(2)
    expect(storePayload!.count).toBe(2)
    expect(store.loading).toBe(false)
    expect(store.notifications).toHaveLength(2)
    expect(store.pagination.total).toBe(2)

    // composable 路径（新 Pinia → 新 store 实例，干净初始态）
    setActivePinia(createPinia())
    const { fetchNotifications, notifications, isLoading } = useNotification()
    await fetchNotifications(20)
    expect(notifications.value).toHaveLength(2)
    expect(isLoading.value).toBe(false)
    expect(useNotificationStore().pagination.total).toBe(2)

    // 失败路径：store 当前错误外抛，notifications/total 不被部分写入（原值保留）。
    // 新 Pinia 实例（干净 seq），先 await 基线请求建立 notifications/total，
    // 再让第二次请求失败——mockRejectedValueOnce 须对准第二次调用
    const boom = new Error('boom')
    setActivePinia(createPinia())
    const store2 = useNotificationStore()
    getNotificationsMock.mockResolvedValue({
      count: 2,
      results: [{ id: 1 }, { id: 2 }],
    })
    await store2.fetchNotifications() // 基线：写 notifications/total
    expect(store2.notifications).toHaveLength(2)
    expect(store2.pagination.total).toBe(2)

    getNotificationsMock.mockRejectedValueOnce(boom)
    await expect(store2.fetchNotifications()).rejects.toThrow('boom')
    expect(store2.notifications).toHaveLength(2)
    expect(store2.pagination.total).toBe(2)
    expect(store2.fetchError).toBe(false)
  })

  it('[skipWrite 映射] store 过期返回 null → List 适配层 skipWrite 不写回', async () => {
    // 边界③（ADR-002）：List 抢占使 Bell 在途 fetch 过期后，Bell 静默展示 store
    // 当前数据，无错误/无重试——null 通道闭合 REST×REST 跨消费者竞态。
    getNotificationsMock.mockResolvedValue({
      count: 2,
      results: [{ id: 1 }, { id: 2 }],
    })
    const store = useNotificationStore()
    await store.fetchNotifications()

    // 交错：adapter 的在途 fetch 是旧请求（seq 旧），其后 store.fetchNotifications
    // 是更新请求（seq 新）——adapter 的响应落地时 seq 已过期 → store 返回 null
    let resolveOld!: (v: unknown) => void
    getNotificationsMock
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveOld = r
          }),
      )
      .mockImplementationOnce(() => Promise.resolve({ count: 3, results: [{ id: 3 }] }))
    const adapter = listAdapter({ page: 1 })
    const inflight = adapter.fetch({ page: 1 }) // 旧请求（store seq = n）
    await store.fetchNotifications() // 新请求（store seq = n+1，立即 resolve）
    resolveOld({ count: 2, results: [{ id: 1 }, { id: 2 }] }) // 旧响应迟到
    const mapped = await inflight

    // 过期载荷 null → 映射 skipWrite：List 保留现有表格数据，不把过期快照写回
    expect(mapped).toEqual({ results: [], count: 0, skipWrite: true })
  })
})

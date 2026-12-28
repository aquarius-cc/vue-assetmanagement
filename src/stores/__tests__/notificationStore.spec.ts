import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useNotificationStore } from '../notificationStore'
import type { NotificationItem } from '@/types/notification'

vi.mock('@/api/notification', () => ({
  notificationAPI: {
    getNotifications: vi.fn(),
    getUnreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
}))

vi.mock('@/utils/logger', () => ({
  logError: vi.fn(),
}))

const makeItem = (id: number, is_read = false): NotificationItem =>
  ({
    id,
    title: `通知-${id}`,
    message: `内容-${id}`,
    type: 'system',
    priority: 'low',
    is_read,
    created_at: '2026-01-01T00:00:00+08:00',
    related_url: null,
  }) as NotificationItem

describe('NotificationStore', () => {
  let notificationStore: ReturnType<typeof useNotificationStore>

  beforeEach(() => {
    const pinia = createPinia()
    setActivePinia(pinia)
    notificationStore = useNotificationStore()
    vi.clearAllMocks()
  })

  describe('初始化状态', () => {
    it('应该初始化为空列表与默认分页', () => {
      expect(notificationStore.notifications).toEqual([])
      expect(notificationStore.loading).toBe(false)
      expect(notificationStore.pagination.page).toBe(1)
      expect(notificationStore.pagination.page_size).toBe(20)
      expect(notificationStore.pagination.total).toBe(0)
    })
  })

  describe('获取通知列表', () => {
    it('分页响应时应将结果与总数写入状态', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 2,
        next: null,
        previous: null,
        results: [makeItem(1), makeItem(2)],
      } as never)

      await notificationStore.fetchNotifications({ page: 1, page_size: 20 })

      expect(notificationStore.notifications).toHaveLength(2)
      expect(notificationStore.pagination.total).toBe(2)
      expect(notificationAPI.getNotifications).toHaveBeenCalledWith({
        page: 1,
        page_size: 20,
      })
    })

    it('数组响应时应以长度作为总数', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue([
        makeItem(1),
        makeItem(2),
        makeItem(3),
      ] as never)

      await notificationStore.fetchNotifications({ page: 1, page_size: 3 })

      expect(notificationStore.notifications).toHaveLength(3)
      expect(notificationStore.pagination.total).toBe(3)
    })

    it('超过单页 20 条时应以 count 为总数并呈现第二页结果', async () => {
      const { notificationAPI } = await import('@/api/notification')
      const page2Items = Array.from({ length: 10 }, (_, i) => makeItem(21 + i))
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 30,
        total_pages: 2,
        page: 2,
        page_size: 20,
        next: null,
        previous: '/api/v1/notifications/?page=1',
        results: page2Items,
      } as never)

      await notificationStore.fetchNotifications({ page: 2, page_size: 20 })

      expect(notificationStore.notifications).toHaveLength(10)
      expect(notificationStore.pagination.total).toBe(30)
      expect(notificationAPI.getNotifications).toHaveBeenCalledWith({ page: 2, page_size: 20 })
    })

    it('空响应时应清空列表', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 0,
        results: [],
      } as never)

      await notificationStore.fetchNotifications({ page: 1 })

      expect(notificationStore.notifications).toEqual([])
      expect(notificationStore.pagination.total).toBe(0)
    })

    it('results 缺失时应以空数组兜底', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 3,
      } as never)

      await notificationStore.fetchNotifications({ page: 1 })

      expect(notificationStore.notifications).toEqual([])
      expect(notificationStore.pagination.total).toBe(3)
    })

    it('请求失败时应抛出异常并关闭loading', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockRejectedValue(new Error('网络错误'))

      await expect(notificationStore.fetchNotifications()).rejects.toThrow('网络错误')
      expect(notificationStore.loading).toBe(false)
    })
  })

  describe('标记已读', () => {
    it('markRead应调用API并同步本地未读状态', async () => {
      const items = [makeItem(1, false), makeItem(2, false)]
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 2,
        results: items,
      } as never)
      await notificationStore.fetchNotifications()

      // [BF-263] markRead 端点 unwrap 后载荷为 data 的空 object {}（BF-264 基线直证；
      // 历史「载荷为 null」注释失真已订正，mock 口径对齐 notificationDualImpl.contract.spec 先例）
      vi.mocked(notificationAPI.markRead).mockResolvedValue({})
      await notificationStore.markRead(1)

      expect(notificationAPI.markRead).toHaveBeenCalledWith(1)
      expect(notificationStore.notifications[0].is_read).toBe(true)
      expect(notificationStore.notifications[1].is_read).toBe(false)
    })

    // [P2/B-4] NotificationList 回归锚：store.markRead 成功后行内 is_read 必须为 true
    // （列表与 store 数组同引用——NotificationList.handleMarkRead 消费此状态，勿在视图层重复赋值）
    it('[B-4] markRead 成功后列表行 is_read 同步为 true（视图同引用回归锚）', async () => {
      const items = [makeItem(7, false)]
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 1,
        results: items,
      } as never)
      await notificationStore.fetchNotifications()
      const row = notificationStore.notifications[0] // 模拟视图持有的行引用

      vi.mocked(notificationAPI.markRead).mockResolvedValue({})
      await notificationStore.markRead(7)

      expect(row.is_read).toBe(true) // 同引用：视图无需刷新即见已读
    })

    it('markRead对列表外ID应仅调用API不做本地更新', async () => {
      const items = [makeItem(1, false)]
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 1,
        results: items,
      } as never)
      await notificationStore.fetchNotifications()

      vi.mocked(notificationAPI.markRead).mockResolvedValue({})
      await notificationStore.markRead(999)

      expect(notificationAPI.markRead).toHaveBeenCalledWith(999)
      expect(notificationStore.notifications[0].is_read).toBe(false)
    })

    it('markAllRead应调用API并将全部通知置为已读', async () => {
      const items = [makeItem(1, false), makeItem(2, false)]
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 2,
        results: items,
      } as never)
      await notificationStore.fetchNotifications()

      vi.mocked(notificationAPI.markAllRead).mockResolvedValue({
        marked_count: 2,
      } as never)
      const result = await notificationStore.markAllRead()

      expect(notificationAPI.markAllRead).toHaveBeenCalled()
      expect(result).toEqual({ marked_count: 2 })
      expect(notificationStore.notifications.every((n) => n.is_read)).toBe(true)
    })
  })

  describe('[M-32/S4] 请求序号守卫', () => {
    it('慢响应不得覆盖新请求的结果（后写不覆盖新写）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      let resolveFirst!: (v: unknown) => void
      let resolveSecond!: (v: unknown) => void
      vi.mocked(notificationAPI.getNotifications)
        .mockImplementationOnce(
          () =>
            new Promise((r) => {
              resolveFirst = r
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((r) => {
              resolveSecond = r
            }),
        )

      const older = notificationStore.fetchNotifications({ page: 1, page_size: 20 })
      const newer = notificationStore.fetchNotifications({ page: 2, page_size: 20 })

      resolveSecond({ count: 1, results: [makeItem(99)] })
      await newer
      resolveFirst({ count: 1, results: [makeItem(1), makeItem(2)] })
      await older

      expect(notificationStore.notifications.map((n) => n.id)).toEqual([99])
      expect(notificationStore.pagination.total).toBe(1)
      expect(notificationStore.loading).toBe(false)
    })

    // [S12/B-32] 收敛后语义变更：过期错误吞掉返回 null（ADR-002 skipWrite 通道），
    // 不再外抛——本用例原断 rejects.toThrow('stale') 为收敛前语义，按裁决改写为
    // resolves.toBeNull()；「过期错误不得复位最新请求 loading」的守卫语义由下行断言保持
    it('过期请求抛错返回 null 且不得复位最新请求的 loading（收敛后 skipWrite 语义）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      let rejectFirst!: (e: unknown) => void
      let resolveSecond!: (v: unknown) => void
      vi.mocked(notificationAPI.getNotifications)
        .mockImplementationOnce(
          () =>
            new Promise((_r, rej) => {
              rejectFirst = rej
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((r) => {
              resolveSecond = r
            }),
        )

      const older = notificationStore.fetchNotifications({ page: 1, page_size: 20 })
      const newer = notificationStore.fetchNotifications({ page: 2, page_size: 20 })
      rejectFirst(new Error('stale'))
      await expect(older).resolves.toBeNull() // 过期错误吞掉：null 而非外抛
      expect(notificationStore.loading).toBe(true) // 过期错误不复位最新请求的 loading

      resolveSecond({ count: 0, results: [] })
      await newer
      expect(notificationStore.loading).toBe(false)
    })

    // [S12/B-32] 过期错误吞掉返回 null（ADR-002：供 List skipWrite，不外抛）
    it('过期请求返回 null 而非外抛（skipWrite 通道）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      let rejectFirst!: (e: unknown) => void
      let resolveSecond!: (v: unknown) => void
      vi.mocked(notificationAPI.getNotifications)
        .mockImplementationOnce(
          () =>
            new Promise((_r, rej) => {
              rejectFirst = rej
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((r) => {
              resolveSecond = r
            }),
        )

      const older = notificationStore.fetchNotifications({ page: 1, page_size: 20 })
      const newer = notificationStore.fetchNotifications({ page: 2, page_size: 20 })
      resolveSecond({ count: 1, results: [makeItem(99)] })
      await newer
      rejectFirst(new Error('stale'))
      await expect(older).resolves.toBeNull()
    })
  })

  // ==========================================================================
  // [S12/B-32] 收敛后新增状态与动作（ADR-002）：写回载荷 / 未读数 / 推送入口 /
  // fetchError 不置 / isMarkingAll 守卫 / fetchUnreadCount 留痕
  // ==========================================================================
  describe('[S12/B-32] 写回载荷与新增状态', () => {
    it('fetchNotifications 成功返回写回载荷（results + count）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 2,
        results: [makeItem(1), makeItem(2)],
      } as never)

      const payload = await notificationStore.fetchNotifications({ page: 1, page_size: 20 })

      expect(payload).not.toBeNull()
      expect(payload!.results).toHaveLength(2)
      expect(payload!.count).toBe(2)
      // 载荷与 store 状态同值（List 适配层以 [...payload.results] 取快照）
      expect(payload!.results).toEqual(notificationStore.notifications)
    })

    it('fetchNotifications 数组响应时以长度作为 count 写入载荷', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue([
        makeItem(1),
        makeItem(2),
        makeItem(3),
      ] as never)

      const payload = await notificationStore.fetchNotifications({ page: 1, page_size: 3 })

      expect(payload).not.toBeNull()
      expect(payload!.count).toBe(3)
      expect(notificationStore.pagination.total).toBe(3)
    })

    it('store 失败外抛异常且不置 fetchError（写入权归 composable）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockRejectedValue(new Error('网络错误'))

      await expect(notificationStore.fetchNotifications()).rejects.toThrow('网络错误')
      // ADR-002：store 承载 fetchError 但本实现不写——List 失败不翻 Bell 错误面板
      expect(notificationStore.fetchError).toBe(false)
    })

    it('markRead 已读项早返回不打 REST，未读成功后本地置位且未读数递减', async () => {
      const { notificationAPI } = await import('@/api/notification')
      const items = [makeItem(1, false), makeItem(2, true)]
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 2,
        results: items,
      } as never)
      await notificationStore.fetchNotifications()
      notificationStore.unreadCount = 2

      vi.mocked(notificationAPI.markRead).mockResolvedValue({})
      await notificationStore.markRead(2) // 已读项：早返回
      expect(notificationAPI.markRead).not.toHaveBeenCalled()
      expect(notificationStore.unreadCount).toBe(2)

      await notificationStore.markRead(1) // 未读项：打 REST + 本地置位 + 未读递减
      expect(notificationAPI.markRead).toHaveBeenCalledWith(1)
      expect(notificationStore.notifications[0].is_read).toBe(true)
      expect(notificationStore.unreadCount).toBe(1)
    })

    it('markRead 未读数已为 0 时递减不越界（Math.max 守卫）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 1,
        results: [makeItem(1, false)],
      } as never)
      await notificationStore.fetchNotifications()
      notificationStore.unreadCount = 0

      vi.mocked(notificationAPI.markRead).mockResolvedValue({})
      await notificationStore.markRead(1)

      expect(notificationStore.unreadCount).toBe(0)
      expect(notificationStore.notifications[0].is_read).toBe(true)
    })

    it('applyNotificationPush 替换式插入头部且未读数 +1（禁 unshift）', () => {
      notificationStore.notifications = [makeItem(1), makeItem(2)]
      notificationStore.unreadCount = 0

      notificationStore.applyNotificationPush(makeItem(3, false))

      // 替换式：新数组头部插入，旧数组不变（快照隔离语义）
      expect(notificationStore.notifications.map((n) => n.id)).toEqual([3, 1, 2])
      expect(notificationStore.unreadCount).toBe(1)
      // 不改 pagination.total（Bell 不消费；List 快照隔离——ADR-002 边界②）
      expect(notificationStore.pagination.total).toBe(0)
    })

    it('markAllRead 成功后全部置已读且未读数清零', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getNotifications).mockResolvedValue({
        count: 2,
        results: [makeItem(1, false), makeItem(2, false)],
      } as never)
      await notificationStore.fetchNotifications()
      notificationStore.unreadCount = 2

      vi.mocked(notificationAPI.markAllRead).mockResolvedValue({ marked_count: 2 })
      const result = await notificationStore.markAllRead()

      expect(result).toEqual({ marked_count: 2 })
      expect(notificationStore.notifications.every((n) => n.is_read)).toBe(true)
      expect(notificationStore.unreadCount).toBe(0)
      expect(notificationStore.isMarkingAll).toBe(false) // finally 复位
    })

    it('markAllRead 并发守卫：进行中第二次调用早退且不打 REST', async () => {
      const { notificationAPI } = await import('@/api/notification')
      let resolveGate!: (v: unknown) => void
      vi.mocked(notificationAPI.markAllRead).mockReturnValue(
        new Promise((r) => {
          resolveGate = r
        }),
      )

      const first = notificationStore.markAllRead()
      const second = notificationStore.markAllRead() // 守卫早退（isMarkingAll 已置位）
      expect(notificationAPI.markAllRead).toHaveBeenCalledTimes(1)
      expect(await second).toBeUndefined()

      resolveGate({ marked_count: 0 })
      await first
      expect(notificationStore.isMarkingAll).toBe(false)
    })

    it('markAllRead 失败时 isMarkingAll 复位（finally 保证可重试）', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.markAllRead).mockRejectedValue(new Error('server down'))

      await expect(notificationStore.markAllRead()).rejects.toThrow('server down')
      expect(notificationStore.isMarkingAll).toBe(false)
    })

    it('fetchUnreadCount 成功写入未读数', async () => {
      const { notificationAPI } = await import('@/api/notification')
      vi.mocked(notificationAPI.getUnreadCount).mockResolvedValue({ count: 5 })

      await notificationStore.fetchUnreadCount()

      expect(notificationStore.unreadCount).toBe(5)
    })

    it('fetchUnreadCount 失败留痕 logError(stores/notificationStore) 且不抛不置错', async () => {
      const { notificationAPI } = await import('@/api/notification')
      const { logError } = await import('@/utils/logger')
      const err = new Error('network')
      vi.mocked(notificationAPI.getUnreadCount).mockRejectedValue(err)

      await expect(notificationStore.fetchUnreadCount()).resolves.toBeUndefined()

      expect(logError).toHaveBeenCalledWith('stores/notificationStore', '获取未读数量失败', err)
      expect(notificationStore.unreadCount).toBe(0)
    })
  })
})

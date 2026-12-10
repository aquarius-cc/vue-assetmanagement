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

      // [P2/B-2] markRead 端点 unwrap 后载荷为 null（类型已订正）
      vi.mocked(notificationAPI.markRead).mockResolvedValue(null)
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

      vi.mocked(notificationAPI.markRead).mockResolvedValue(null)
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

      vi.mocked(notificationAPI.markRead).mockResolvedValue(undefined as never)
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

    it('过期请求抛错时不得复位最新请求的 loading', async () => {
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
      await expect(older).rejects.toThrow('stale')
      expect(notificationStore.loading).toBe(true)

      resolveSecond({ count: 0, results: [] })
      await newer
      expect(notificationStore.loading).toBe(false)
    })
  })
})

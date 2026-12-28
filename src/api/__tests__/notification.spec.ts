import { describe, it, expect, vi, beforeEach, expectTypeOf } from 'vitest'
import type { MarkReadResponse } from '@/types/notification'

const { mockGet, mockPost, mockUnwrapResponse } = vi.hoisted(() => ({
  mockGet: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
  mockPost: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
  mockUnwrapResponse: vi.fn(
    async (promise: Promise<{ code: number; data: unknown; message: string }>) => {
      const res = await promise
      if (res.code !== 0) throw new Error(res.message || '请求失败')
      return res.data
    },
  ),
}))

vi.mock('@/api/request', () => ({
  get: mockGet,
  post: mockPost,
  unwrapResponse: mockUnwrapResponse,
  clearCacheByPattern: vi.fn(),
}))

import { notificationAPI } from '@/api/notification'

describe('notificationAPI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('getNotifications calls GET /notifications/ with params cast', async () => {
    await notificationAPI.getNotifications({ page: 1, is_read: false } as never)
    expect(mockGet).toHaveBeenCalledWith('/notifications/', { page: 1, is_read: false })
  })

  it('getUnreadCount calls GET /notifications/unread-count/', async () => {
    await notificationAPI.getUnreadCount()
    expect(mockGet).toHaveBeenCalledWith('/notifications/unread-count/')
  })

  it('markRead calls POST /notifications/{id}/read/', async () => {
    // [BF-263] unwrap 后载荷为 data 的空 object {}（非 null）——后端
    // success_response 缺省 data → {}，BF-264 基线直证；expectTypeOf 仅可读补充，
    // 类型门禁实证以生产源码契约锁 MarkReadResponseContractCheck 的 type-check 为准
    mockPost.mockResolvedValueOnce({ code: 0, data: {}, message: '已标记为已读' })
    const result = await notificationAPI.markRead(12)
    expect(mockPost).toHaveBeenCalledWith('/notifications/12/read/')
    expect(result).toEqual({})
    expect(result).not.toBeNull()
    expectTypeOf<MarkReadResponse>().toEqualTypeOf<Record<string, never>>()
  })

  it('markAllRead calls POST /notifications/read-all/', async () => {
    await notificationAPI.markAllRead()
    expect(mockPost).toHaveBeenCalledWith('/notifications/read-all/')
  })
})

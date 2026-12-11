/**
 * [BF-225/Step 2] requestErrors 分类工具行为锚（P4-12#10 语义残留补齐）
 *
 * 锁定 isRequestCanceled 双判短路与 isTransientError 瞬时面：
 * 主动取消不得判瞬时（否则瞬时故障强制登出/重试链误触发，P4/M3 根因）。
 */
import { describe, it, expect } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'

import { isRequestCanceled, isTransientError } from '../requestErrors'

function makeAxiosError(status?: number): AxiosError {
  const config = { headers: new AxiosHeaders() }
  const response =
    status === undefined
      ? undefined
      : {
          status,
          data: null,
          statusText: '',
          headers: {},
          config: config as never,
        }
  return new AxiosError(
    'Request failed',
    status ? undefined : 'ERR_NETWORK',
    config as never,
    undefined,
    response as never,
  )
}

describe('requestErrors', () => {
  describe('isRequestCanceled', () => {
    it('ERR_CANCELED 标准码 → true', () => {
      const err = new AxiosError('canceled', 'ERR_CANCELED')
      expect(isRequestCanceled(err)).toBe(true)
    })

    it('__CANCEL__ 标志（axios isCancel 判定依据）→ true', () => {
      const err = makeAxiosError() as AxiosError & { __CANCEL__?: boolean }
      err.__CANCEL__ = true
      expect(isRequestCanceled(err)).toBe(true)
    })

    it('普通 AxiosError → false', () => {
      expect(isRequestCanceled(makeAxiosError(500))).toBe(false)
    })

    it('非 Axios 错误 → false', () => {
      expect(isRequestCanceled(new Error('boom'))).toBe(false)
      expect(isRequestCanceled('string')).toBe(false)
      expect(isRequestCanceled(undefined)).toBe(false)
    })
  })

  describe('isTransientError', () => {
    it('取消信号先行短路：ERR_CANCELED → false（不判瞬时）', () => {
      const err = new AxiosError('canceled', 'ERR_CANCELED')
      expect(isTransientError(err)).toBe(false)
    })

    it('__CANCEL__ 标志同样短路 → false', () => {
      const err = makeAxiosError() as AxiosError & { __CANCEL__?: boolean }
      err.__CANCEL__ = true
      expect(isTransientError(err)).toBe(false)
    })

    it('无响应（网络断开/超时）→ true', () => {
      expect(isTransientError(makeAxiosError())).toBe(true)
    })

    it('429 限流 → true', () => {
      expect(isTransientError(makeAxiosError(429))).toBe(true)
    })

    it('5xx 服务器错误 → true（500/502/503 边界）', () => {
      expect(isTransientError(makeAxiosError(500))).toBe(true)
      expect(isTransientError(makeAxiosError(502))).toBe(true)
      expect(isTransientError(makeAxiosError(503))).toBe(true)
    })

    it('4xx（非 429）→ false', () => {
      expect(isTransientError(makeAxiosError(400))).toBe(false)
      expect(isTransientError(makeAxiosError(401))).toBe(false)
      expect(isTransientError(makeAxiosError(403))).toBe(false)
      expect(isTransientError(makeAxiosError(404))).toBe(false)
    })

    it('非 Axios 错误 → false', () => {
      expect(isTransientError(new Error('boom'))).toBe(false)
    })
  })
})

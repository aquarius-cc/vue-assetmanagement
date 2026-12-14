/**
 * [BF-225/Step 2] requestErrors 分类工具行为锚（P4-12#10 语义残留补齐）
 *
 * 锁定 isRequestCanceled 双判短路与 isTransientError 瞬时面：
 * 主动取消不得判瞬时（否则瞬时故障强制登出/重试链误触发，P4/M3 根因）。
 *
 * [BF-228/6-1] classifyAuthFailure 三态分类锚（R1 收口，BF-225 边界①）：
 * 取消→transient→terminal 优先级；显式断言分类名（isTransientError 仅布尔面，
 * 不测 401→'terminal' 分类归属）。
 */
import { describe, it, expect } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'

import { isRequestCanceled, isTransientError, classifyAuthFailure } from '../requestErrors'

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

  // ===== [BF-228/6-1] classifyAuthFailure 三态分类（R1 收口，BF-225 边界①） =====
  describe('classifyAuthFailure', () => {
    it('ERR_CANCELED 标准码 → canceled', () => {
      const err = new AxiosError('canceled', 'ERR_CANCELED')
      expect(classifyAuthFailure(err)).toBe('canceled')
    })

    it('__CANCEL__ 标志 → canceled', () => {
      const err = makeAxiosError() as AxiosError & { __CANCEL__?: boolean }
      err.__CANCEL__ = true
      expect(classifyAuthFailure(err)).toBe('canceled')
    })

    it('取消且无响应 → canceled（优先级 canceled→transient→terminal）', () => {
      const err = new AxiosError('canceled', 'ERR_CANCELED', undefined, undefined, undefined)
      expect(err.response).toBeUndefined()
      expect(classifyAuthFailure(err)).toBe('canceled')
    })

    it('无响应（网络断开/超时）→ transient', () => {
      expect(classifyAuthFailure(makeAxiosError())).toBe('transient')
    })

    it('429 限流 → transient', () => {
      expect(classifyAuthFailure(makeAxiosError(429))).toBe('transient')
    })

    it('5xx 服务器错误 → transient（500/502/503 边界）', () => {
      expect(classifyAuthFailure(makeAxiosError(500))).toBe('transient')
      expect(classifyAuthFailure(makeAxiosError(502))).toBe('transient')
      expect(classifyAuthFailure(makeAxiosError(503))).toBe('transient')
    })

    it('401 未授权 → terminal（分类名直断言，区别于 isTransientError 布尔面）', () => {
      expect(isTransientError(makeAxiosError(401))).toBe(false)
      expect(classifyAuthFailure(makeAxiosError(401))).toBe('terminal')
    })

    it('4xx（非 429）→ terminal（400/403/404 边界）', () => {
      expect(classifyAuthFailure(makeAxiosError(400))).toBe('terminal')
      expect(classifyAuthFailure(makeAxiosError(403))).toBe('terminal')
      expect(classifyAuthFailure(makeAxiosError(404))).toBe('terminal')
    })

    it('非 Axios 错误 → terminal', () => {
      expect(classifyAuthFailure(new Error('boom'))).toBe('terminal')
      expect(classifyAuthFailure('string')).toBe('terminal')
      expect(classifyAuthFailure(undefined)).toBe('terminal')
    })
  })
})

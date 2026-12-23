import { describe, it, expect, vi, beforeEach } from 'vitest'
import { submitBatch, extractErrorMessage } from '../SubmitBatch'
import { isApiError } from '@/utils/errorHandler'

// [批次5/1-5] mock 改 async importActual 展开真实模块——SubmitBatch 新增 formatFieldErrors
// 导入后，全量替换 mock 会使 formatFieldErrors 为 undefined；展开后仅覆写 isApiError 守卫。
vi.mock('@/utils/errorHandler', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/errorHandler')>('@/utils/errorHandler')
  return {
    ...actual,
    isApiError: vi.fn((error: unknown): error is any => {
      return error !== null && typeof error === 'object' && 'isAxiosError' in error
    }),
  }
})

describe('SubmitBatch', () => {
  // [批次5/1-5] importActual 展开后 isApiError 为 vi.fn，须逐用例重置防 mockReturnValue 跨用例泄漏
  // （原全量 mock 的 isApiError 是纯函数无状态，掩盖了缺失重置；extractErrorMessage 块设 true 后
  // 泄漏到 submitBatch 块会使普通 Error 误入 AxiosError 兜底分支）
  beforeEach(() => {
    ;(isApiError as any).mockReset()
    ;(isApiError as any).mockImplementation((error: unknown): error is any => {
      return error !== null && typeof error === 'object' && 'isAxiosError' in error
    })
  })

  describe('extractErrorMessage', () => {
    it('should extract detail from Axios error', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          data: {
            detail: 'Validation error',
          },
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      expect(extractErrorMessage(axiosError)).toBe('Validation error')
    })

    it('should extract array detail from Axios error', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          data: {
            detail: ['Error 1', 'Error 2'],
          },
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      expect(extractErrorMessage(axiosError)).toBe('Error 1；Error 2')
    })

    it('should extract message from Axios error', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          data: {
            message: 'Field error',
          },
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      expect(extractErrorMessage(axiosError)).toBe('Field error')
    })

    it('should extract field errors from Axios error', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          data: {
            name: ['Required'],
            email: ['Invalid format'],
          },
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      const result = extractErrorMessage(axiosError)
      expect(result).toContain('name: Required')
      expect(result).toContain('email: Invalid format')
    })

    it('should return HTTP status fallback for Axios error', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          status: 404,
          data: {},
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      expect(extractErrorMessage(axiosError)).toBe('请求失败 (404)')
    })

    it('should extract message from Error object', () => {
      const error = new Error('Standard error')
      ;(isApiError as any).mockReturnValue(false)
      expect(extractErrorMessage(error)).toBe('Standard error')
    })

    it('should handle string errors', () => {
      ;(isApiError as any).mockReturnValue(false)
      expect(extractErrorMessage('String error')).toBe('String error')
    })

    it('should return fallback for unknown errors', () => {
      ;(isApiError as any).mockReturnValue(false)
      expect(extractErrorMessage(null)).toBe('未知错误')
      expect(extractErrorMessage(undefined)).toBe('未知错误')
      expect(extractErrorMessage(123)).toBe('未知错误')
    })

    // [批次5/1-5] CT-4 红灯用例：信封字段错误（旧逻辑直接返回泛化文案「参数验证失败」）
    it('should extract field errors from envelope data (code + data)', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          status: 400,
          data: { code: 400, message: '参数验证失败', data: { name: ['必填'] } },
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      expect(extractErrorMessage(axiosError)).toBe('name: 必填')
    })

    // [批次5/1-5] 回归屏障：裸泛化 message 不被当作字段格式化（改动前后都应通过）
    it('should return bare generic message without field prefix', () => {
      const axiosError = {
        isAxiosError: true,
        response: {
          status: 400,
          data: { message: '参数验证失败' },
        },
      }
      ;(isApiError as any).mockReturnValue(true)
      const result = extractErrorMessage(axiosError)
      expect(result).toBe('参数验证失败')
      expect(result).not.toMatch(/^message:/)
    })
  })

  describe('submitBatch', () => {
    it('should submit all items successfully', async () => {
      const dataList = [{ id: 1 }, { id: 2 }, { id: 3 }]
      const createFn = vi.fn().mockResolvedValue({})
      const options = {
        entityName: 'Test',
        idField: 'id' as keyof { id: number },
      }

      const result = await submitBatch(dataList, createFn, options)

      expect(result.successCount).toBe(3)
      expect(result.failedItems).toHaveLength(0)
      expect(createFn).toHaveBeenCalledTimes(3)
    })

    it('should handle mixed success and failure', async () => {
      const dataList = [{ id: 1 }, { id: 2 }, { id: 3 }]
      const createFn = vi.fn().mockImplementation((item: { id: number }) => {
        if (item.id === 2) {
          return Promise.reject(new Error('Failed item 2'))
        }
        return Promise.resolve({})
      })
      const options = {
        entityName: 'Test',
        idField: 'id' as keyof { id: number },
      }

      const result = await submitBatch(dataList, createFn, options)

      expect(result.successCount).toBe(2)
      expect(result.failedItems).toHaveLength(1)
      expect(result.failedItems[0].item).toEqual({ id: 2 })
      expect(result.failedItems[0].error).toBe('Failed item 2')
    })

    it('should respect concurrency setting', async () => {
      const dataList = Array.from({ length: 10 }, (_, i) => ({ id: i }))
      const createFn = vi.fn().mockResolvedValue({})
      const options = {
        entityName: 'Test',
        idField: 'id' as keyof { id: number },
        concurrency: 2,
      }

      await submitBatch(dataList, createFn, options)

      expect(createFn).toHaveBeenCalledTimes(10)
    })

    it('should handle empty data list', async () => {
      const createFn = vi.fn()
      const options = {
        entityName: 'Test',
        idField: 'id' as keyof { id: number },
      }

      const result = await submitBatch([], createFn, options)

      expect(result.successCount).toBe(0)
      expect(result.failedItems).toHaveLength(0)
      expect(createFn).not.toHaveBeenCalled()
    })

    it('should handle all items failing', async () => {
      const dataList = [{ id: 1 }, { id: 2 }]
      const createFn = vi.fn().mockRejectedValue(new Error('Always fails'))
      const options = {
        entityName: 'Test',
        idField: 'id' as keyof { id: number },
      }

      const result = await submitBatch(dataList, createFn, options)

      expect(result.successCount).toBe(0)
      expect(result.failedItems).toHaveLength(2)
    })
  })
})

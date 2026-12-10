import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ElMessage } from 'element-plus'
import {
  validationTagType,
  validationTagText,
  warnSingleFileExceeded,
  EXCEED_SINGLE_FILE_MESSAGE,
} from '../batchImportHelpers'

vi.mock('element-plus', () => ({
  ElMessage: { warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}))

type Row = {
  validationStatus: 'success' | 'error'
  submitStatus?: 'pending' | 'success' | 'error'
}

function makeRow(status: Row): Row {
  return status
}

describe('batchImportHelpers', () => {
  describe('validationTagType', () => {
    it('submitStatus error 优先返回 danger', () => {
      expect(
        validationTagType(makeRow({ validationStatus: 'success', submitStatus: 'error' })),
      ).toBe('danger')
    })

    it('submitStatus success 返回 success', () => {
      expect(
        validationTagType(makeRow({ validationStatus: 'success', submitStatus: 'success' })),
      ).toBe('success')
    })

    it('未提交且校验失败返回 danger', () => {
      expect(validationTagType(makeRow({ validationStatus: 'error' }))).toBe('danger')
    })

    it('未提交且校验成功返回 success', () => {
      expect(validationTagType(makeRow({ validationStatus: 'success' }))).toBe('success')
    })
  })

  describe('validationTagText', () => {
    it('submitStatus error 返回提交失败', () => {
      expect(
        validationTagText(makeRow({ validationStatus: 'success', submitStatus: 'error' })),
      ).toBe('提交失败')
    })

    it('submitStatus success 返回已提交', () => {
      expect(
        validationTagText(makeRow({ validationStatus: 'success', submitStatus: 'success' })),
      ).toBe('已提交')
    })

    it('未提交且校验失败返回验证失败', () => {
      expect(validationTagText(makeRow({ validationStatus: 'error' }))).toBe('验证失败')
    })

    it('未提交且校验成功返回有效', () => {
      expect(validationTagText(makeRow({ validationStatus: 'success' }))).toBe('有效')
    })
  })

  // [P4/E-7] 8 个 :limit="1" 批导组件共用的越限提示（单一文案来源，DR-1）
  describe('warnSingleFileExceeded', () => {
    beforeEach(() => {
      vi.clearAllMocks()
    })

    it('越限时弹 warning 且文案为单一来源常量', () => {
      warnSingleFileExceeded()
      expect(ElMessage.warning).toHaveBeenCalledTimes(1)
      expect(ElMessage.warning).toHaveBeenCalledWith(EXCEED_SINGLE_FILE_MESSAGE)
      expect(EXCEED_SINGLE_FILE_MESSAGE).toBe('一次只能导入一个 Excel 文件，请先移除当前文件')
    })
  })
})

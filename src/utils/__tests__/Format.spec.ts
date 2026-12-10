// TECHNICAL_DEBT: >500 lines（存量文件，2026-07-07 基线前已超限；本次修改新增 <50 行，暂不拆分）
import { describe, it, expect, vi } from 'vitest'
import {
  formatDate,
  formatDateTime,
  formatDateTimeFull,
  formatPrice,
  formatNumber,
  contractiInfoFormate,
  assetCurrentStatusMapping,
  contractTypeMapping,
  storageMapping,
  userStatusMapping,
  getStatusDisplay,
  validateUserStatus,
  transformAndValidateExcelUser,
  transformAndValidateExcelDepartment,
  outassetTypeMapping,
  getAssetStatusText,
  parseExcelDate,
  USER_STATUS_INPUT_MAPPING,
  USER_STATUS_DISPLAY_MAPPING,
} from '../Format'

vi.mock('@/types/user', () => ({
  EmployeeStatus: {
    ACTIVE: 'active',
    LEFT: 'left',
    RETIREMENT: 'retirement',
  },
}))

describe('Format', () => {
  describe('formatDate', () => {
    it('returns null for null or undefined', () => {
      expect(formatDate(null)).toBeNull()
      expect(formatDate(undefined)).toBeNull()
    })

    it('formats Date object correctly', () => {
      const date = new Date(2024, 0, 15)
      expect(formatDate(date)).toBe('2024-01-15')
    })

    it('formats string date correctly', () => {
      expect(formatDate('2024-03-25')).toBe('2024-03-25')
      expect(formatDate('2024-12-31T00:00:00Z')).toBe('2024-12-31')
    })

    it('formats timestamp correctly', () => {
      const timestamp = new Date(2024, 5, 15).getTime()
      expect(formatDate(timestamp)).toBe('2024-06-15')
    })

    it('formats 10-digit second timestamp correctly', () => {
      const timestamp = Math.floor(new Date(2024, 5, 15).getTime() / 1000)
      expect(formatDate(timestamp)).toBe('2024-06-15')
    })

    it('returns null for invalid date string', () => {
      expect(formatDate('invalid-date')).toBeNull()
    })

    it('returns null for empty string', () => {
      expect(formatDate('')).toBeNull()
    })

    it('handles edge cases', () => {
      const leapYearDate = new Date(2024, 1, 29)
      expect(formatDate(leapYearDate)).toBe('2024-02-29')
      const newYearDate = new Date(2024, 0, 1)
      expect(formatDate(newYearDate)).toBe('2024-01-01')
    })
  })

  describe('formatPrice', () => {
    it('formats number to two decimal places', () => {
      expect(formatPrice(1000)).toBe('1000.00')
      expect(formatPrice(99.9)).toBe('99.90')
      expect(formatPrice(0)).toBe('0.00')
    })

    it('formats string to two decimal places', () => {
      expect(formatPrice('1234')).toBe('1234.00')
      expect(formatPrice('99.5')).toBe('99.50')
    })

    it('returns default 0.00 for null', () => {
      expect(formatPrice(null)).toBe('0.00')
    })

    it('returns default 0.00 for undefined', () => {
      expect(formatPrice(undefined)).toBe('0.00')
    })

    it('returns default 0.00 for NaN string', () => {
      expect(formatPrice('abc')).toBe('0.00')
    })

    it('handles negative numbers', () => {
      expect(formatPrice(-100)).toBe('-100.00')
    })
  })

  describe('formatNumber', () => {
    it('returns 0 for null', () => {
      expect(formatNumber(null)).toBe('0')
    })

    it('returns 0 for undefined', () => {
      expect(formatNumber(undefined)).toBe('0')
    })

    it('returns 0 for empty string', () => {
      expect(formatNumber('')).toBe('0')
    })

    it('returns 0 for NaN string', () => {
      expect(formatNumber('abc')).toBe('0')
    })

    it('formats number with locale', () => {
      expect(formatNumber(1234)).toBe('1,234')
      expect(formatNumber(1234567)).toBe('1,234,567')
    })

    it('formats string number', () => {
      expect(formatNumber('1234')).toBe('1,234')
    })
  })

  describe('contractiInfoFormate', () => {
    it('returns empty object for null input', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(contractiInfoFormate(null as any)).toEqual({})
      expect(warnSpy).toHaveBeenCalled()
      warnSpy.mockRestore()
    })

    it('returns empty object for undefined input', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(contractiInfoFormate(undefined as any)).toEqual({})
      warnSpy.mockRestore()
    })

    it('formats contract data with dates and numbers', () => {
      const input = {
        contract_code: 'C001',
        contract_name: 'Test',
        contract_amount: '5000',
        contract_warranty_period: '3',
        settlemented_price: '1000',
        amount_paid: '2000',
        contract_type: ' purchase ',
        contract_start_date: '2024-01-15',
        contract_status: 'pending',
      }
      const result = contractiInfoFormate(input)
      expect(result.contract_code).toBe('C001')
      expect(result.contract_amount).toBe(5000)
      expect(result.contract_warranty_period).toBe(3)
      expect(result.settlemented_price).toBe(1000)
      expect(result.amount_paid).toBe(2000)
      expect(result.contract_type).toBe('purchase')
      expect(result.contract_start_date).toBe('2024-01-15')
      expect(result.contract_status).toBe('pending')
    })

    it('handles null number fields with defaults', () => {
      const input = {
        contract_amount: null,
        contract_warranty_period: null,
        settlemented_price: null,
        amount_paid: null,
        contract_type: null,
        contract_status: null,
      }
      const result = contractiInfoFormate(input)
      expect(result.contract_amount).toBeUndefined()
      expect(result.contract_warranty_period).toBeUndefined()
      expect(result.settlemented_price).toBeNull()
      expect(result.amount_paid).toBe(0)
      expect(result.contract_type).toBeUndefined()
    })

    it('D4: contract_amount undefined → undefined（资产上下文剥离后不产 NaN）', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const result = contractiInfoFormate({
        contract_code: 'C002',
        contract_amount: undefined,
        amount_paid: undefined,
      } as any)
      expect(result.contract_amount).toBeUndefined()
      expect(result.amount_paid).toBe(0)
      expect(String(result.contract_amount)).not.toContain('NaN')
      warnSpy.mockRestore()
    })

    it('works with vue ref input', async () => {
      const { ref } = await import('vue')
      const input = ref({
        contract_code: 'C002',
        contract_status: 'purchasing',
      })
      const result = contractiInfoFormate(input as any)
      expect(result.contract_code).toBe('C002')
      expect(result.contract_status).toBe('purchasing')
    })
  })

  describe('assetCurrentStatusMapping', () => {
    it('contains all required status mappings', () => {
      expect(assetCurrentStatusMapping).toHaveProperty('in_store', '在库')
      expect(assetCurrentStatusMapping).toHaveProperty('recycled_pending', '已回收待发放')
      expect(assetCurrentStatusMapping).toHaveProperty('in_use', '在用')
      expect(assetCurrentStatusMapping).toHaveProperty('broken', '已损坏')
      expect(assetCurrentStatusMapping).toHaveProperty('repairing', '维修中')
      expect(assetCurrentStatusMapping).toHaveProperty('lost', '已遗失')
      expect(assetCurrentStatusMapping).toHaveProperty('damaged', '待报废')
      expect(assetCurrentStatusMapping).toHaveProperty('scrapped', '已报废')
    })
  })

  describe('contractTypeMapping', () => {
    it('maps all contract types', () => {
      expect(contractTypeMapping.tender_procurement).toBe('招标采购合同')
      expect(contractTypeMapping.service).toBe('服务合同')
      expect(contractTypeMapping.information_construction).toBe('信息化建设合同')
      expect(contractTypeMapping.direct_procurement).toBe('直接采购合同')
    })
  })

  describe('storageMapping', () => {
    it('maps storage types', () => {
      expect(storageMapping.newasset).toBe('新货仓库')
      expect(storageMapping.recycle).toBe('回收仓库')
      expect(storageMapping.broken).toBe('损坏存放仓库')
      expect(storageMapping.damaged).toBe('待报废仓库')
    })
  })

  describe('userStatusMapping', () => {
    it('maps all user statuses', () => {
      expect(userStatusMapping.active).toBe('在职员工')
      expect(userStatusMapping.left).toBe('离职员工')
      expect(userStatusMapping.retirement).toBe('退休员工')
    })
  })

  describe('getStatusDisplay', () => {
    it('returns correct display text for valid status', () => {
      expect(getStatusDisplay('active')).toBe('在职员工')
      expect(getStatusDisplay('left')).toBe('离职员工')
      expect(getStatusDisplay('retirement')).toBe('退休员工')
    })

    it('returns raw status for unknown status', () => {
      expect(getStatusDisplay('unknown')).toBe('unknown')
    })

    it('returns 未知 for undefined', () => {
      expect(getStatusDisplay(undefined)).toBe('未知')
    })
  })

  describe('getAssetStatusText', () => {
    it('returns correct text for valid status', () => {
      expect(getAssetStatusText('in_store')).toBe('在库')
      expect(getAssetStatusText('in_use')).toBe('在用')
      expect(getAssetStatusText('broken')).toBe('已损坏')
    })

    it('returns raw value for unknown status (C-1 决策: 原始值回退)', () => {
      expect(getAssetStatusText('unknown')).toBe('unknown')
    })

    it('returns 未知 for null or undefined', () => {
      expect(getAssetStatusText(null)).toBe('未知')
      expect(getAssetStatusText(undefined)).toBe('未知')
    })
  })

  describe('outassetTypeMapping', () => {
    it('maps out asset types', () => {
      expect(outassetTypeMapping.receive).toBe('领用')
      expect(outassetTypeMapping.borrow).toBe('借用')
      expect(outassetTypeMapping.reissue).toBe('重新发放')
    })
  })

  describe('USER_STATUS_INPUT_MAPPING', () => {
    it('maps all input status values', () => {
      expect(USER_STATUS_INPUT_MAPPING['在职']).toBe('active')
      expect(USER_STATUS_INPUT_MAPPING['离职']).toBe('left')
      expect(USER_STATUS_INPUT_MAPPING['退休']).toBe('retirement')
      expect(USER_STATUS_INPUT_MAPPING['在职员工']).toBe('active')
      expect(USER_STATUS_INPUT_MAPPING['离职员工']).toBe('left')
      expect(USER_STATUS_INPUT_MAPPING['退休员工']).toBe('retirement')
    })
  })

  describe('USER_STATUS_DISPLAY_MAPPING', () => {
    it('maps status to display text', () => {
      expect(USER_STATUS_DISPLAY_MAPPING['active']).toBe('在职')
      expect(USER_STATUS_DISPLAY_MAPPING['left']).toBe('离职')
      expect(USER_STATUS_DISPLAY_MAPPING['retirement']).toBe('退休')
    })
  })

  describe('validateUserStatus', () => {
    it('returns EmployeeStatus for valid Chinese input', () => {
      expect(validateUserStatus('在职')).toBe('active')
      expect(validateUserStatus('离职')).toBe('left')
      expect(validateUserStatus('退休')).toBe('retirement')
    })

    it('returns EmployeeStatus for valid English input', () => {
      expect(validateUserStatus('active')).toBe('active')
      expect(validateUserStatus('left')).toBe('left')
      expect(validateUserStatus('retirement')).toBe('retirement')
    })

    it('returns null for invalid status', () => {
      expect(validateUserStatus('unknown')).toBeNull()
      expect(validateUserStatus('')).toBeNull()
    })

    it('trims and lowercases input', () => {
      expect(validateUserStatus('  ACTIVE  ')).toBe('active')
      expect(validateUserStatus('  Inactive  ')).toBeNull()
    })
  })

  describe('transformAndValidateExcelUser', () => {
    const departmentCodeMap: Record<string, string> = {
      D001: '技术部',
      D002: '财务部',
    }

    it('transforms valid excel data', () => {
      const excelData = {
        姓名: '张三',
        工号: 'E001',
        电话: '13800138000',
        位置: '北京',
        状态: '在职',
        部门代码: 'D001',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('success')
      expect(result.user_name).toBe('张三')
      expect(result.user_jobcode).toBe('E001')
      expect(result.user_phone).toBe('13800138000')
      expect(result.user_location).toBe('北京')
      expect(result.user_status).toBe('active')
      expect(result.user_department_code).toBe('D001')
      expect(result.user_department_name).toBe('技术部')
    })

    it('returns error for missing user_name', () => {
      const excelData = {
        工号: 'E001',
        电话: '13800138000',
        状态: '在职',
        部门代码: 'D001',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('姓名')
    })

    it('returns error for missing user_jobcode', () => {
      const excelData = {
        姓名: '张三',
        电话: '13800138000',
        状态: '在职',
        部门代码: 'D001',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('工号')
    })

    it('returns error for missing user_phone', () => {
      const excelData = {
        姓名: '张三',
        工号: 'E001',
        状态: '在职',
        部门代码: 'D001',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('电话')
    })

    it('returns error for missing user_department_code', () => {
      const excelData = {
        姓名: '张三',
        工号: 'E001',
        电话: '13800138000',
        状态: '在职',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('部门代码')
    })

    it('returns error for invalid status', () => {
      const excelData = {
        姓名: '张三',
        工号: 'E001',
        电话: '13800138000',
        状态: '未知状态',
        部门代码: 'D001',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('不合法')
    })

    it('returns error for non-existent department code', () => {
      const excelData = {
        姓名: '张三',
        工号: 'E001',
        电话: '13800138000',
        状态: '在职',
        部门代码: 'D999',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('不存在')
    })

    it('uses default description when not provided', () => {
      const excelData = {
        姓名: '张三',
        工号: 'E001',
        电话: '13800138000',
        状态: '在职',
        部门代码: 'D001',
      }
      const result = transformAndValidateExcelUser(excelData, departmentCodeMap)
      expect(result.user_description).toBe('')
    })
  })

  describe('transformAndValidateExcelDepartment', () => {
    it('transforms valid department data', () => {
      const excelData = {
        部门编码: 'D001',
        部门名称: '技术部',
        部门信息员: '张三',
      }
      const result = transformAndValidateExcelDepartment(excelData)
      expect(result.validationStatus).toBe('success')
      expect(result.department_code).toBe('D001')
      expect(result.department_name).toBe('技术部')
      expect(result.department_information).toBe('张三')
    })

    it('returns error for missing department_code', () => {
      const excelData = {
        部门名称: '技术部',
        部门信息员: '张三',
      }
      const result = transformAndValidateExcelDepartment(excelData)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('部门编码不能为空')
    })

    it('returns error for missing department_name', () => {
      const excelData = {
        部门编码: 'D001',
        部门信息员: '张三',
      }
      const result = transformAndValidateExcelDepartment(excelData)
      expect(result.validationStatus).toBe('error')
      expect(result.validationError).toContain('部门名称不能为空')
    })
  })

  describe('parseExcelDate', () => {
    it('returns empty string for empty input', () => {
      expect(parseExcelDate('')).toBe('')
    })

    it('returns YYYY-MM-DD directly if already formatted', () => {
      expect(parseExcelDate('2024-01-15')).toBe('2024-01-15')
    })

    it('parses MM-DD-YYYY format', () => {
      const result = parseExcelDate('01/15/2024')
      expect(result).toBe('2024-01-15')
    })

    // [P5/F-1] 精确日期断言（原仅正则格式，抓不到 1900 闰年差一天）：
    // 六值边界经 excelDate.ts 单一真源逐值核算——serial 1 旧实现 new Date(1900,0,0)
    // 错为 1899-12-31；serial 60 为 Excel 虚构闰日，钳制 1900-02-28（登记偏差不硬编码）
    it.each([
      ['1', '1900-01-01'],
      ['59', '1900-02-28'],
      ['60', '1900-02-28'], // 虚构 1900-02-29 无法用真实 ISO 日期表示
      ['61', '1900-03-01'],
      ['2958465', '9999-12-31'], // Excel 1900 系统最大值
      ['2958466', '2958466'], // 越界 → 原样返回
      ['45000', '2023-03-15'], // 现代日期抽样（Excel 常见量级）
    ])('parses numeric serial %s → %s exactly', (input, expected) => {
      expect(parseExcelDate(input)).toBe(expected)
    })

    it('returns empty string for invalid date', () => {
      expect(parseExcelDate('not-a-date')).toBe('')
    })

    it('handles DD/MM/YYYY format', () => {
      // 首部 > 12 视为 DD/MM/YYYY（如 25/12/2024 解析为 2024-12-25）
      const result = parseExcelDate('25/12/2024')
      expect(result).toBe('2024-12-25')
    })
  })

  describe('formatDateTime', () => {
    it('returns empty string for null or undefined', () => {
      expect(formatDateTime(null)).toBe('')
      expect(formatDateTime(undefined)).toBe('')
    })

    it('returns empty string for empty string', () => {
      expect(formatDateTime('')).toBe('')
    })

    it('formats valid date string to MM-DD HH:mm', () => {
      expect(formatDateTime('2024-03-15T14:30:00')).toBe('03-15 14:30')
    })

    it('returns empty string for invalid date', () => {
      expect(formatDateTime('not-a-date')).toBe('')
    })

    it('handles midnight correctly', () => {
      expect(formatDateTime('2024-01-01T00:00:00')).toBe('01-01 00:00')
    })
  })

  describe('formatDateTimeFull', () => {
    it('returns empty string for null or undefined', () => {
      expect(formatDateTimeFull(null)).toBe('')
      expect(formatDateTimeFull(undefined)).toBe('')
    })

    it('returns empty string for empty string', () => {
      expect(formatDateTimeFull('')).toBe('')
    })

    it('formats valid date string to YYYY-MM-DD HH:mm:ss', () => {
      expect(formatDateTimeFull('2024-03-15T14:30:45')).toBe('2024-03-15 14:30:45')
    })

    it('returns empty string for invalid date', () => {
      expect(formatDateTimeFull('not-a-date')).toBe('')
    })

    it('handles midnight correctly', () => {
      expect(formatDateTimeFull('2024-01-01T00:00:00')).toBe('2024-01-01 00:00:00')
    })
  })

  // [M-15] 业务日期固定渲染：4 时区矩阵（防假绿前置断言 + resetModules 动态 import 重估模块级 Intl）
  describe.each(['Asia/Shanghai', 'UTC', 'America/New_York', 'Pacific/Kiritimati'])(
    'M-15 业务日期在 %s 浏览器时区下固定为东八区',
    (tz) => {
      it('ISO 业务日期不跨日', async () => {
        const original = process.env.TZ
        process.env.TZ = tz
        vi.resetModules()
        try {
          expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz)
          const { formatDate, formatDateTimeFull } = await import('../Format')
          expect(formatDate('2026-01-01T00:30:00+08:00')).toBe('2026-01-01')
          expect(formatDate('2026-03-25')).toBe('2026-03-25')
          expect(formatDateTimeFull('2026-01-01T00:30:45+08:00')).toBe('2026-01-01 00:30:45')
        } finally {
          process.env.TZ = original
          vi.resetModules()
        }
      })
    },
  )

  // [M-15] todayLocalISO 走业务时区（防静默漏改）：漏改必然红（旧路径返回本地日历当天）
  describe('M-15 todayLocalISO 走业务时区', () => {
    afterEach(() => {
      vi.useRealTimers()
      process.env.TZ = 'Asia/Shanghai'
      vi.resetModules()
    })

    it('UTC 16:30（= 东八区次日 00:30）返回业务次日，而非本地日历当天', async () => {
      process.env.TZ = 'UTC'
      vi.resetModules()
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
      const { todayLocalISO, toLocalDateString } = await import('../Format')
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-01-01T16:30:00Z'))
      expect(toLocalDateString(new Date())).toBe('2026-01-01')
      expect(todayLocalISO()).toBe('2026-01-02')
    })
  })

  // [A4/MA-04] useDashboardPage 等价重建回归锚：year/weekday/午夜边界（UTC 下旧实现必红）
  describe('A4 业务时区仪表盘时间', () => {
    afterEach(() => {
      vi.useRealTimers()
      process.env.TZ = 'UTC'
      vi.resetModules()
    })

    it('UTC 浏览器时区下 00:30Z 渲染为东八区 08:30 / 2026年11月16日星期一', async () => {
      process.env.TZ = 'UTC'
      vi.resetModules()
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-11-16T00:30:00Z'))
      const { toBusinessDateTimeParts, toBusinessWeekday } = await import('../Format')
      const parts = toBusinessDateTimeParts(new Date())
      expect(`${parts.hour}:${parts.minute}:${parts.second}`).toBe('08:30:00')
      expect(`${parts.year}年${parts.month}月${parts.day}日${toBusinessWeekday(new Date())}`).toBe(
        '2026年11月16日星期一',
      )
    })

    it('午夜边界（CST 00:00）hour 为 00 而非 24（h23），星期中文渲染', async () => {
      process.env.TZ = 'UTC'
      vi.resetModules()
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-11-15T16:00:00Z'))
      const { toBusinessDateTimeParts, toBusinessWeekday } = await import('../Format')
      const parts = toBusinessDateTimeParts(new Date())
      expect(`${parts.hour}:${parts.minute}:${parts.second}`).toBe('00:00:00')
      expect(toBusinessWeekday(new Date())).toBe('星期一')
    })
  })

  describe('formatPriceWithThousands（【MA-21】千分位下沉）', () => {
    it('千分位 + 两位小数', async () => {
      const { formatPriceWithThousands } = await import('../Format')
      expect(formatPriceWithThousands(1000)).toBe('1,000.00')
      expect(formatPriceWithThousands(1234567.891)).toBe('1,234,567.89')
    })

    it('null/undefined/NaN → "0.00"', async () => {
      const { formatPriceWithThousands } = await import('../Format')
      expect(formatPriceWithThousands(null)).toBe('0.00')
      expect(formatPriceWithThousands(undefined)).toBe('0.00')
      expect(formatPriceWithThousands(Number.NaN)).toBe('0.00')
    })

    it('字符串数字输入等价数值输入', async () => {
      const { formatPriceWithThousands } = await import('../Format')
      expect(formatPriceWithThousands('1000')).toBe('1,000.00')
    })
  })
})

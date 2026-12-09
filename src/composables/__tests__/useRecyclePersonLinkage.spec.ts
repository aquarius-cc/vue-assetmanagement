import { describe, it, expect, vi, beforeEach } from 'vitest'
import { nextTick } from 'vue'

vi.mock('@/composables/useSuggestionFetcher', () => ({
  createSuggestionFetcher: vi.fn((options: Record<string, unknown>) => {
    return vi.fn(async (queryString: string, cb: (results: unknown[]) => void) => {
      if (!queryString || queryString.trim() === '') {
        cb([])
        return
      }
      try {
        let items = await (options.fetchData as (q: string) => Promise<unknown[]>)(
          queryString.trim(),
        )
        if (options.filter) {
          items = items.filter(options.filter as (item: unknown) => boolean)
        }
        let suggestions = items.map(options.transform as (item: unknown) => unknown)
        if (options.keywordMatch) {
          suggestions = suggestions.filter((item: unknown) =>
            (options.keywordMatch as (item: unknown, kw: string) => boolean)(item, queryString),
          )
        }
        if (options.sort) {
          suggestions.sort(options.sort as (a: unknown, b: unknown) => number)
        }
        cb(suggestions)
      } catch {
        cb([])
      }
    })
  }),
}))

import { useRecyclePersonLinkage } from '../useRecyclePersonLinkage'

describe('useRecyclePersonLinkage', () => {
  let mockGetByName: ReturnType<typeof vi.fn>
  let mockGetById: ReturnType<typeof vi.fn>
  let mockOnJobcodeChange: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetByName = vi.fn().mockResolvedValue([])
    mockGetById = vi.fn().mockResolvedValue(null)
    mockOnJobcodeChange = vi.fn()
  })

  describe('initialization', () => {
    it('returns correct initial state', () => {
      const { name } = useRecyclePersonLinkage(mockGetByName, mockGetById, mockOnJobcodeChange)

      expect(name.value).toBe('')
    })
  })

  describe('setName', () => {
    it('sets the name value', () => {
      const { name, setName } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      setName('John')

      expect(name.value).toBe('John')
    })

    // [批次2/M2] 删旧用例「triggers watch to resolve jobcode」——v2.5 删除 watch 反查链路
    // （employees[0] 兜底是数据错误源：同名员工落库第一人），setName 不再触发按名反查。

    // [批次2/M2] setName 双参：传 code → 直接回显不推断（编辑态/重置）
    it('setName 传 code 时直接回显姓名并写入工号（不触发反查）', () => {
      const { name, setName } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      setName('John', 'EMP-001')

      expect(name.value).toBe('John')
      expect(mockOnJobcodeChange).toHaveBeenCalledWith('EMP-001')
      expect(mockGetByName).not.toHaveBeenCalled()
    })

    // [批次2/M2] setName 单参（手改）→ 清码（onJobcodeChange('')），不按名反查
    it('setName 单参（手改）时清空工号（不反查）', () => {
      const { name, setName } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      setName('John')

      expect(name.value).toBe('John')
      expect(mockOnJobcodeChange).toHaveBeenCalledWith('')
      expect(mockGetByName).not.toHaveBeenCalled()
    })
  })

  describe('handleSelect', () => {
    it('sets name and calls onJobcodeChange', () => {
      const { handleSelect, name } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      const suggestion = {
        employee_name: 'Alice',
        employee_jobcode: 'EMP-002',
      } as never

      handleSelect(suggestion)

      expect(name.value).toBe('Alice')
      expect(mockOnJobcodeChange).toHaveBeenCalledWith('EMP-002')
    })
  })

  describe('getNameByCode', () => {
    it('returns name when employee found', async () => {
      mockGetById.mockResolvedValue({ employee_name: 'Bob' })

      const { getNameByCode } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      const result = await getNameByCode('EMP-003')

      expect(result).toBe('Bob')
      expect(mockGetById).toHaveBeenCalledWith('EMP-003')
    })

    it('returns null when employee not found', async () => {
      mockGetById.mockResolvedValue(null)

      const { getNameByCode } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      const result = await getNameByCode('EMP-999')

      expect(result).toBeNull()
    })
  })

  // [批次2/M2] 旧「watch behavior」describe 两用例已删——依赖被删的 watch 按名反查链路
  // （getCodeByName/employees[0] 兜底）。v2.5 无 watch：姓名清空清码由 setName 单参用例
  // 覆盖、精确写工号由 handleSelect 用例覆盖、回显守卫由 selectPending 用例覆盖。

  // [批次2/M2] 核心判别：重名员工选中工号不被覆盖（旧 employees[0] 兜底 + watch 反查
  // 会把选中后写的工号用「同名第一人」覆盖——数据错误源）。
  describe('handleSelect 精确写工号（重名不覆盖）', () => {
    it('重名员工选中第二人工号不被同名第一人覆盖', async () => {
      // 同名「张三」两人：选中第二人 EMP-002
      mockGetByName.mockResolvedValue([
        { employee_name: '张三', employee_jobcode: 'EMP-001' },
        { employee_name: '张三', employee_jobcode: 'EMP-002' },
      ])

      const { handleSelect, name } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      handleSelect({ employee_name: '张三', employee_jobcode: 'EMP-002', value: '张三' } as never)
      await nextTick()
      await nextTick()

      // 选中即精确写 EMP-002；即便后续有按名反查也不得覆盖成 EMP-001
      expect(name.value).toBe('张三')
      expect(mockOnJobcodeChange).toHaveBeenCalledWith('EMP-002')
      // v2.5 删除 watch 反查：getByName 不因选中而被再次调用覆盖工号
      expect(mockGetByName).not.toHaveBeenCalled()
    })

    // [批次2/M2] 选中后 el-autocomplete 触发 @update:model-value 回显姓名 → setName(单参)
    // 须识别为「选中回显」只消费一次、不误清工号（selectPending 守卫）。
    it('选中后回显姓名（setName 单参）不误清刚写入的工号', async () => {
      mockGetByName.mockResolvedValue([{ employee_name: '李四', employee_jobcode: 'EMP-010' }])

      const { setName, handleSelect } = useRecyclePersonLinkage(
        mockGetByName,
        mockGetById,
        mockOnJobcodeChange,
      )

      handleSelect({ employee_name: '李四', employee_jobcode: 'EMP-010', value: '李四' } as never)
      // 选中回显：el-autocomplete 把同一姓名回传 → setName 单参
      setName('李四')

      // 回显只消费一次：工号保持 EMP-010，不被清成 ''
      expect(mockOnJobcodeChange).toHaveBeenNthCalledWith(1, 'EMP-010')
      expect(mockOnJobcodeChange).not.toHaveBeenCalledWith('')
    })
  })
})

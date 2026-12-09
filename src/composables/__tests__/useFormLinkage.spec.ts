import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reactive } from 'vue'
import { useFormLinkage } from '../useFormLinkage'

const mocks = vi.hoisted(() => ({
  elMessage: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}))

vi.mock('element-plus', () => ({
  ElMessage: mocks.elMessage,
}))

interface AutocompleteItem {
  recordname: string
  recordcode: string
}

function setup(overrides: Partial<Parameters<typeof useFormLinkage<AutocompleteItem>>[0]> = {}) {
  const formData = reactive<Record<string, unknown>>({
    asset_name_display: '',
    damaged_asset_code: '',
  })
  const fetcher = overrides.fetcher ?? vi.fn(async () => [])
  const linkage = useFormLinkage<AutocompleteItem>({
    formData,
    displayField: 'asset_name_display',
    codeField: 'damaged_asset_code',
    getDisplayValue: (item) => item.recordname,
    getCodeValue: (item) => item.recordcode,
    fetcher,
    ...overrides,
  })
  return { formData, fetcher, linkage }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useFormLinkage', () => {
  it('fetchSuggestions 查询结果通过 transform 回传', async () => {
    const { fetcher, linkage } = setup({
      fetcher: vi.fn(async () => [
        { recordname: '服务器', recordcode: 'A001' },
        { recordname: '打印机', recordcode: 'A002' },
      ]),
    })
    const cb = vi.fn()
    await linkage.fetchSuggestions('服务', cb)
    expect(fetcher).toHaveBeenCalledWith('服务')
    // [批次2/M1] transform 保留原始字段（recordname/recordcode）供 handleSelect 取码——
    // 旧精确比较 [{value}] 锁定的是「transform 丢字段」缺陷形态，改 toMatchObject 容纳
    // 原始字段，同时保留「value 正确映射显示值」意图。
    expect(cb).toHaveBeenCalledWith([
      expect.objectContaining({ value: '服务器' }),
      expect.objectContaining({ value: '打印机' }),
    ])
  })

  it('fetchSuggestions 空关键词时直接返回空结果', async () => {
    const { fetcher, linkage } = setup()
    const cb = vi.fn()
    await linkage.fetchSuggestions('   ', cb)
    expect(fetcher).not.toHaveBeenCalled()
    expect(cb).toHaveBeenCalledWith([])
  })

  it('fetchSuggestions 异常时回传空结果', async () => {
    const { linkage } = setup({
      fetcher: vi.fn(async () => {
        throw new Error('boom')
      }),
    })
    const cb = vi.fn()
    await linkage.fetchSuggestions('服务', cb)
    expect(cb).toHaveBeenCalledWith([])
  })

  it('handleSelect 回填展示值与编码值', () => {
    const { formData, linkage } = setup()
    linkage.handleSelect({ recordname: '服务器', recordcode: 'A001' })
    expect(formData.asset_name_display).toBe('服务器')
    expect(formData.damaged_asset_code).toBe('A001')
  })

  it('handleNameChange 空值清空编码字段', () => {
    const { formData, linkage } = setup()
    formData.damaged_asset_code = 'A001'
    linkage.handleNameChange('  ')
    expect(formData.damaged_asset_code).toBe('')
  })

  // [批次2/M1] 反转旧行为「非空值保留编码」→「手改非空名称即清码」：
  // 选中后手动改名若保留旧编码，提交 name=B + code=A（数据挂错资产）。
  it('handleNameChange 手改非空名称即清空编码字段', () => {
    const { formData, linkage } = setup()
    formData.damaged_asset_code = 'A001'
    linkage.handleNameChange('服务器B')
    expect(formData.damaged_asset_code).toBe('')
  })

  // [批次2/M1] transform 必须保留原始字段——el-autocomplete 把 transform 产物回传
  // @select，若只留 {value} 则 getCodeValue(item) 取不到编码（生产链路真断点）。
  it('fetchSuggestions transform 保留原始字段供 handleSelect 取码', async () => {
    const { linkage } = setup({
      fetcher: vi.fn(async () => [{ recordname: '服务器', recordcode: 'A001' }]),
    })
    let captured: unknown
    await linkage.fetchSuggestions('服务', (results) => {
      captured = results[0]
    })
    // 回传的建议项须含原始字段（recordname/recordcode），而非仅 {value}
    expect(captured).toMatchObject({ value: '服务器', recordname: '服务器', recordcode: 'A001' })
  })

  // [批次2/M1] 端到端锚定 transform 缺陷：cb 回传项直接喂 handleSelect 仍须取到编码
  it('handleSelect 消费 transform 回传项能取到编码（端到端）', async () => {
    const { formData, linkage } = setup({
      fetcher: vi.fn(async () => [{ recordname: '服务器', recordcode: 'A001' }]),
    })
    let item: Record<string, unknown> = {}
    await linkage.fetchSuggestions('服务', (results) => {
      item = results[0] as unknown as Record<string, unknown>
    })
    linkage.handleSelect(item)
    expect(formData.asset_name_display).toBe('服务器')
    expect(formData.damaged_asset_code).toBe('A001')
  })

  // [批次2/M1] 选中回显（@change 紧随 @select 触发）须保留编码，不误清
  it('handleNameChange 选中回显值时保留编码', () => {
    const { formData, linkage } = setup()
    linkage.handleSelect({ recordname: '服务器', recordcode: 'A001' })
    // 选中后 el-autocomplete 触发 @change 回显同一显示值 → 编码须保留
    linkage.handleNameChange('服务器')
    expect(formData.damaged_asset_code).toBe('A001')
  })

  it('handleNameBlur 空值时清空编码字段', async () => {
    const { formData, linkage, fetcher } = setup()
    await linkage.handleNameBlur(blurEvent('  '))
    expect(formData.damaged_asset_code).toBe('')
    expect(fetcher).not.toHaveBeenCalled()
  })

  // [批次2/M1] 旧行为「已设置编码直接返回」在新语义下改为：选中未改动（编码在场且
  // 当前值===选中显示值）才跳过反查；手改后（编码被清/值≠选中）须重新反查。
  it('handleNameBlur 选中未改动（编码在场且值===选中显示值）时跳过反查', async () => {
    const { formData, linkage, fetcher } = setup()
    linkage.handleSelect({ recordname: '服务器', recordcode: 'A001' })
    // 选中后编码在场、当前值仍为选中显示值 → 跳过
    await linkage.handleNameBlur(blurEvent('服务器'))
    expect(fetcher).not.toHaveBeenCalled()
    expect(formData.damaged_asset_code).toBe('A001')
  })

  it('handleNameBlur 匹配到单条记录时回填', async () => {
    const { formData, linkage } = setup({
      fetcher: vi.fn(async () => [{ recordname: '服务器', recordcode: 'A001' }]),
    })
    await linkage.handleNameBlur(blurEvent('服务器'))
    expect(formData.asset_name_display).toBe('服务器')
    expect(formData.damaged_asset_code).toBe('A001')
  })

  it('handleNameBlur 无匹配记录时提示', async () => {
    const { formData, linkage, fetcher } = setup({ fetcher: vi.fn(async () => []) })
    await linkage.handleNameBlur(blurEvent('不存在'))
    expect(formData.damaged_asset_code).toBe('')
    expect(mocks.elMessage.warning).toHaveBeenCalledWith('未找到匹配的记录')
    expect(fetcher).toHaveBeenCalledWith('不存在')
  })

  // [批次2/M1] 多命中不再静默取第一条（旧 :106-109 行为）——须清码 + 告警让用户从建议列表选
  it('handleNameBlur 匹配到多条记录时清码并告警（不静默取第一条）', async () => {
    const { formData, linkage } = setup({
      fetcher: vi.fn(async () => [
        { recordname: '服务器', recordcode: 'A001' },
        { recordname: '服务器二号', recordcode: 'A002' },
      ]),
    })
    await linkage.handleNameBlur(blurEvent('服务器'))
    expect(formData.damaged_asset_code).toBe('')
    expect(mocks.elMessage.warning).toHaveBeenCalledWith('匹配到多条记录，请从建议列表中选择')
  })

  // [批次2/M1] 连续 blur 竞态守卫：旧请求后到须被丢弃，不覆盖新请求结果
  it('handleNameBlur 连续触发时丢弃过期响应（竞态守卫）', async () => {
    let resolveFirst: (v: { recordname: string; recordcode: string }[]) => void = () => {}
    const fetcher = vi.fn(async (q: string) => {
      if (q === 'first') {
        return new Promise((resolve) => {
          resolveFirst = resolve as (v: { recordname: string; recordcode: string }[]) => void
        })
      }
      return [{ recordname: 'second', recordcode: 'B002' }]
    })
    const { formData, linkage } = setup({ fetcher })
    // 第一次 blur（first）挂起 → 第二次 blur（second）先完成
    const firstBlur = linkage.handleNameBlur(blurEvent('first'))
    await linkage.handleNameBlur(blurEvent('second'))
    expect(formData.damaged_asset_code).toBe('B002')
    // 释放 first 的旧响应——过期须被丢弃，编码不被旧结果覆盖
    resolveFirst([{ recordname: 'first', recordcode: 'A001' }])
    await firstBlur
    expect(formData.damaged_asset_code).toBe('B002')
  })

  it('handleNameBlur 查询异常时清空编码', async () => {
    const { formData, linkage, fetcher } = setup({
      fetcher: vi.fn(async () => {
        throw new Error('boom')
      }),
    })
    await linkage.handleNameBlur(blurEvent('服务器'))
    expect(formData.damaged_asset_code).toBe('')
    expect(fetcher).toHaveBeenCalledWith('服务器')
  })

  function blurEvent(value: string): FocusEvent {
    return { target: { value } } as unknown as FocusEvent
  }
})

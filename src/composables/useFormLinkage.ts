/**
 * @file 表单字段联动通用 Composable（el-autocomplete 名称→编码联动）
 * @module composables/useFormLinkage
 * @description
 *   封装「建议获取 → 选择回填 → 失焦兜底匹配」的通用模式，
 *   消除各 Form 组件中 createSuggestionFetcher + handleSelect + handleXxxChange + handleXxxBlur 的重复代码（DR-1）。
 *
 * @callers
 *   - components/componentsdetails/detils/DamagedAssetForm.vue（资产/合同/仓库 3 组联动）
 *   - （预留）UnregisteredAssetForm.vue 等同构表单
 * @dependsOn
 *   - composables/useSuggestionFetcher: createSuggestionFetcher 工厂
 *   - utils/requestSequence: createRequestSequence 请求序号守卫单源（[C-21] blurSeq 迁移 2026-12-28）
 */
import { ElMessage } from 'element-plus'
import { createSuggestionFetcher } from '@/composables/useSuggestionFetcher'
import { createRequestSequence } from '@/utils/requestSequence'

/** 配置项 */
export interface FormLinkageOptions<T> {
  /** 响应式 formData 对象（reactive） */
  formData: Record<string, unknown>
  /** 显示字段名（如 'asset_name_display'） */
  displayField: string
  /** 编码字段名（如 'damaged_asset_code'） */
  codeField: string
  /**
   * 数据获取函数：接收查询关键词，返回原始数据数组
   * 与 createSuggestionFetcher 的 fetchData 对齐
   * M-16：getList seq 过期时返回 undefined，fetcher 允许返回 undefined
   */
  fetcher: (query: string) => Promise<T[] | undefined>
  /** 从建议项中提取显示值（用于 handleSelect + handleBlur） */
  getDisplayValue: (item: Record<string, unknown>) => string
  /** 从建议项中提取编码值（用于 handleSelect + handleBlur） */
  getCodeValue: (item: Record<string, unknown>) => string
}

/** 返回值（[批次2/M1] 建议项类型收紧为 T & { value }：transform 保留原始字段，
 *  handleSelect 才能取到编码——旧 { value: string }[] 丢原始字段是数据挂错资产根因） */
export interface FormLinkageReturn<T = Record<string, unknown>> {
  /** el-autocomplete 的 :fetch-suggestions 绑定 */
  fetchSuggestions: (
    queryString: string,
    cb: (results: (T & { value: string })[]) => void,
  ) => Promise<void>
  /** el-autocomplete 的 @select 绑定 */
  handleSelect: (item: T & { value: string }) => void
  /** el-autocomplete 的 @change 绑定 */
  handleNameChange: (value: string) => void
  /** el-autocomplete 的 @blur 绑定 */
  handleNameBlur: (event: FocusEvent) => Promise<void>
}

/**
 * 表单字段联动 Composable
 *
 * @example
 * ```ts
 * const assetLinkage = useFormLinkage<AssetDetail>({
 *   formData,
 *   displayField: 'asset_name_display',
 *   codeField: 'damaged_asset_code',
 *   fetcher: (q) => assetStore.getByName(q),
 *   getDisplayValue: (a) => a.asset_name,
 *   getCodeValue: (a) => a.recordcode,
 * })
 * // 模板绑定
 * // :fetch-suggestions="assetLinkage.fetchSuggestions"
 * // @select="assetLinkage.handleSelect"
 * // @change="assetLinkage.handleNameChange"
 * // @blur="assetLinkage.handleNameBlur"
 * ```
 */
export function useFormLinkage<T>(options: FormLinkageOptions<T>): FormLinkageReturn<T> {
  const { formData, displayField, codeField, fetcher, getDisplayValue, getCodeValue } = options

  // [批次2/M1] 三态守卫（对齐 useEmployeeLinkage.ts:27-60 的 selectFlag 先例）：
  // selectFlag 区分「选中后 @change 回显」与「用户手改」；selectedDisplay 锚定选中显示值；
  // blurSeq 使在途/过期 blur 响应失效（竞态守卫）。
  let selectFlag = false
  let selectedDisplay: string | null = null
  const blurSeq = createRequestSequence()

  /** 建议获取（[批次2/M1] transform 保留原始字段：el-autocomplete 把 transform 产物回传
   *  @select，若只留 {value} 则 getCodeValue 取不到编码——数据挂错资产根因） */
  const fetchSuggestions = createSuggestionFetcher<T, T & { value: string }>({
    fetchData: fetcher,
    transform: (item: T) =>
      ({
        ...(item as object),
        value: getDisplayValue(item as unknown as Record<string, unknown>),
      }) as T & { value: string },
  })

  /** 选择建议项：回填显示值 + 编码值（raw 现含原始字段，getCodeValue 才取得到编码） */
  const handleSelect = (item: T & { value: string }) => {
    const raw = item as unknown as Record<string, unknown>
    const display = getDisplayValue(raw)
    selectedDisplay = display
    selectFlag = false
    blurSeq.invalidate() // 选中后使在途 blur 过期
    formData[displayField] = display
    formData[codeField] = getCodeValue(raw)
  }

  /** 输入值变化：[批次2/M1] 手改非空名称即清码（旧 :90-94 仅空值清→选中后改名保留旧编码，
   *  提交 name=B + code=A 数据挂错资产）；仅「选中后 @change 回显同一显示值」保留编码 */
  const handleNameChange = (value: string) => {
    // 正在消费选中后的 @change 回显：保留编码
    if (!selectFlag && selectedDisplay !== null && value === selectedDisplay) {
      selectFlag = true
      return
    }
    selectFlag = true
    formData[codeField] = '' // 手改即清码
    blurSeq.invalidate() // 手改后使在途 blur 过期
  }

  /** 失焦兜底：[批次2/M1] 已选中且未改动才跳过；否则重新查询；唯一命中回填、多/零命中清码
   *  告警（旧 :97-117 静默取第一条 + 无竞态守卫）；blurSeq 使过期响应丢弃 */
  const handleNameBlur = async (event: FocusEvent) => {
    const currentValue = (event.target as HTMLInputElement).value
    // 已选中且未改动才跳过；否则重新查询
    if (formData[codeField] && currentValue === selectedDisplay) return
    if (!currentValue.trim()) {
      formData[codeField] = ''
      return
    }
    const seq = blurSeq.next()
    try {
      const items = (await fetcher(currentValue.trim())) ?? []
      if (!blurSeq.isCurrent(seq)) return // 过期响应丢弃
      if (items.length === 1) {
        const only = items[0] as unknown as Record<string, unknown>
        const display = getDisplayValue(only)
        selectedDisplay = display
        formData[displayField] = display
        formData[codeField] = getCodeValue(only)
      } else {
        formData[codeField] = ''
        ElMessage.warning(items.length ? '匹配到多条记录，请从建议列表中选择' : '未找到匹配的记录')
      }
    } catch {
      if (blurSeq.isCurrent(seq)) formData[codeField] = ''
    }
  }

  return { fetchSuggestions, handleSelect, handleNameChange, handleNameBlur }
}

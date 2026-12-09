/**
 * @file 回收人姓名-工号联动（自动完成建议、选中、名称反查）
 * @module composables/useRecyclePersonLinkage
 * @exports
 *   - useRecyclePersonLinkage: 回收人联动 composable
 * @callers
 *   - components/componentsdetails/detils/RecycleAssetForm.vue
 * @dependsOn
 *   - types/user: EmployeeExtended 类型
 *   - composables/useSuggestionFetcher: 通用建议获取器
 */
import { ref } from 'vue'
import type { EmployeeExtended } from '@/types/user'
import { createSuggestionFetcher } from '@/composables/useSuggestionFetcher'

// [批次2/M2] 删除 watch 按名反查链路（getCodeByName + watch(name)）：
// employees[0] 兜底是数据错误源——handleSelect 写姓名触发 watch 用「同名第一人」工号
// 覆盖刚选中那条；同名员工落库第一人；watch 无竞态守卫。改为 handleSelect 精确写选中
// 工号 + setName 双参（传 code 直接回显不推断 / 单参手改即清码）+ selectPending 回显守卫。
export function useRecyclePersonLinkage(
  getByName: (name: string) => Promise<EmployeeExtended[]>,
  getById: (code: string) => Promise<EmployeeExtended | null>,
  onJobcodeChange: (code: string) => void,
) {
  const name = ref('')
  let selectPending = false
  let selectedDisplay: string | null = null

  const getNameByCode = async (code: string): Promise<string | null> => {
    const employee = await getById(code)
    return employee?.employee_name ?? null
  }

  const userSuggestions = createSuggestionFetcher<
    EmployeeExtended,
    EmployeeExtended & { value: string }
  >({
    fetchData: async (query: string) => (await getByName(query)) || [],
    filter: () => true,
    // [批次2/M2] value 回显姓名（旧 employee_jobcode）：el-autocomplete 选中后回填输入框
    // 文本为姓名；建议项渲染用 item.employee_name/employee_jobcode 原始字段（transform 保留）
    transform: (item) => ({ ...item, value: item.employee_name }),
    keywordMatch: (item, keyword) => item.employee_name.includes(keyword),
  })

  /** 选中建议项：精确写选中工号（不被同名反查覆盖）+ 锚定回显姓名 */
  const handleSelect = (suggestion: EmployeeExtended & { value: string }) => {
    selectedDisplay = suggestion.employee_name || ''
    selectPending = true
    name.value = selectedDisplay
    onJobcodeChange(suggestion.employee_jobcode) // 精确写选中工号
  }

  /** [批次2/M2] 传 code：编辑态/重置直接回显不推断；不传：手改即清码。
   *  selectPending 守卫识别「选中后 @update:model-value 回显姓名」只消费一次、不误清工号 */
  const setName = (n: string, code?: string) => {
    if (code !== undefined) {
      selectPending = false
      selectedDisplay = null
      name.value = n
      onJobcodeChange(code)
      return
    }
    if (selectPending) {
      const isEcho = n === selectedDisplay
      selectPending = false
      selectedDisplay = null
      if (isEcho) return // 选中回显只消费一次
    }
    name.value = n
    onJobcodeChange('') // 手改即清码
  }

  return { name, userSuggestions, handleSelect, setName, getNameByCode }
}

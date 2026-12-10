/**
 * @file 部门信息缓存，按工号批量预取部门名称
 * @module composables/useDepartmentCache
 * @exports
 *   - useDepartmentCache: 部门缓存 composable（cache / prefetch / getDeptName）
 * @callers
 *   - components/componentsdetails/detils/RecycleAssetForm.vue
 * @dependsOn
 *   - types/department: DepartmentBrief 类型
 *   - api/user: getEmployeeDepartment 接口
 */
import { reactive } from 'vue'
import type { DepartmentBrief } from '@/types/department'
import { userAPI } from '@/api/user'

export function useDepartmentCache() {
  const cache = reactive<Record<string, DepartmentBrief>>({})

  const prefetch = async (jobcodes: string[]) => {
    // [P4/E-9] !cache[jc] 替代 !(jc in cache)：历史已写入的 null 不再永久占位（可重取）
    const missing = [...new Set(jobcodes.filter((jc) => jc && !cache[jc]))]
    if (missing.length === 0) return
    const results = await Promise.allSettled(missing.map((jc) => userAPI.getEmployeeDepartment(jc)))
    results.forEach((result, i) => {
      // [P4/E-9] 防御：仅 fulfilled 且值为有效对象才写缓存——接口 200+data:null 不再
      // 写入 null 形成永久负缓存（rejected 分支语义不变，本就不写）
      if (
        result.status === 'fulfilled' &&
        result.value &&
        typeof result.value === 'object' &&
        'department_code' in result.value
      ) {
        cache[missing[i]] = result.value
      }
    })
  }

  const getDeptName = (jobcode: string | undefined): string => {
    return jobcode ? (cache[jobcode]?.department_name ?? '') : ''
  }

  return { cache, prefetch, getDeptName }
}

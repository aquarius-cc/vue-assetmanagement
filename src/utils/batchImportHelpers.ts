/**
 * @file 批量导入公共辅助函数，提供验证状态标签类型与文本、单文件上传越限提示
 * @module src/utils/batchImportHelpers
 * @exports
 *   - validationTagType: 根据验证/提交状态返回 Element Plus 标签类型
 *   - validationTagText: 根据验证/提交状态返回标签显示文本
 *   - EXCEED_SINGLE_FILE_MESSAGE / warnSingleFileExceeded: 单文件上限越限提示（P4/E-7，8 个批导组件共用）
 *   - HeaderExample: 表头说明行接口
 *   - ExampleColumn: 示例数据列配置接口
 * @callers
 *   - composables/useBatchImport
 *   - components/componentsdetails/detils/*BatchImport.vue（8 个 :limit="1" 组件）
 * @dependsOn
 *   - @/composables/useBatchImport (ValidatedRow 类型)
 *   - element-plus (ElMessage)
 */

import type { ValidatedRow } from '@/composables/useBatchImport'
import { ElMessage } from 'element-plus'

/** [P4/E-7] 单文件上限越限提示文案（8 个批导组件 :on-exceed 共用单一来源，DR-1） */
export const EXCEED_SINGLE_FILE_MESSAGE = '一次只能导入一个 Excel 文件，请先移除当前文件'

/**
 * [P4/E-7] el-upload 单文件上限越限处理：仅提示、不清除已选文件（让用户显式移除）。
 * 旧实现 :limit="1" 未挂 on-exceed → 第二个文件被静默拒绝，用户无感知。
 */
export function warnSingleFileExceeded(): void {
  ElMessage.warning(EXCEED_SINGLE_FILE_MESSAGE)
}

/** 验证状态标签类型 */
export function validationTagType<T>(row: ValidatedRow<T>): string {
  if (row.submitStatus === 'error') return 'danger'
  if (row.submitStatus === 'success') return 'success'
  if (row.validationStatus === 'error') return 'danger'
  return 'success'
}

/** 验证状态标签文本 */
export function validationTagText<T>(row: ValidatedRow<T>): string {
  if (row.submitStatus === 'error') return '提交失败'
  if (row.submitStatus === 'success') return '已提交'
  if (row.validationStatus === 'error') return '验证失败'
  return '有效'
}

/** 表头说明行 */
export interface HeaderExample {
  headerName: string
  field: string
  required: boolean
  example: string
  remark: string
}

/** 示例数据列配置 */
export interface ExampleColumn {
  prop: string
  label: string
}

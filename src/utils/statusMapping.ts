/**
 * @file 统一状态映射工具，提供各类业务状态的标签、类型与颜色映射
 * @module src/utils/statusMapping
 * @exports
 *   - ASSET_STATUS_MAP: 资产状态映射表
 *   - OUTASSET_STATUS_MAP: 出库状态映射表
 *   - APPROVAL_STATUS_MAP: 审批状态映射表
 *   - REPAIR_STATUS_MAP: 维修状态映射表
 *   - CONTRACT_STATUS_MAP: 合同状态映射表（对齐 ContractStatus 八状态）
 *   - HARD_DISK_STATUS_MAP: 硬盘状态映射表
 *   - EMPLOYEE_STATUS_MAP: 员工状态映射表
 *   - ASSET_TYPE_MAP: 资产分类映射表
 *   - STATUS_COLOR_MAP: 状态颜色 hex 映射表
 *   - getStatusInfo: 通用状态映射获取函数
 *   - getAssetStatusText / getAssetStatusTagType: 资产状态文本与标签类型
 *   - getApprovalStatusText / getApprovalStatusTagType: 审批状态文本与标签类型
 *   - getRepairStatusText / getRepairStatusTagType: 维修状态文本与标签类型
 *   - getContractStatusText / getContractStatusTagType: 合同状态文本与标签类型
 *   - getHardDiskStatusText / getHardDiskStatusTagType: 硬盘状态文本与标签类型
 *   - getOutAssetStatusText / getOutAssetStatusTagType: 出库状态文本与标签类型
 *   - getEmployeeStatusText / getEmployeeStatusTagType: 员工状态文本与标签类型
 *   - getStatusColor: 获取状态对应的 hex 颜色值
 * @callers
 *   - stores/dashboard
 *   - components/commoncomponents/StatusTag.vue
 * @dependsOn
 *   - 无外部依赖
 */

import { logWarn } from '@/utils/logger'
import { AssetCurrentStatus } from '@/types/asset'

// ===== 资产状态映射 =====
// 【BF-252/2.4】键面收敛至 AssetCurrentStatus 计算属性（运行时键值逐字不变，8 态字符串字面
// 仅存于 types/asset.ts 单源；AST 守卫 assetStatusLiteralSource.spec.ts 只扫本两声明的键节点）
export const ASSET_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  [AssetCurrentStatus.IN_STORE]: { label: '在库', type: 'success' },
  [AssetCurrentStatus.IN_USE]: { label: '在用', type: 'primary' },
  [AssetCurrentStatus.RECYCLED_PENDING]: { label: '已回收待发放', type: 'info' },
  [AssetCurrentStatus.BROKEN]: { label: '已损坏', type: 'danger' },
  [AssetCurrentStatus.REPAIRING]: { label: '维修中', type: 'warning' },
  [AssetCurrentStatus.LOST]: { label: '已遗失', type: 'danger' },
  [AssetCurrentStatus.DAMAGED]: { label: '待报废', type: 'warning' },
  [AssetCurrentStatus.SCRAPPED]: { label: '已报废', type: 'info' },
}

// ===== 出库状态映射（出库资产的当前状态，对齐 OutAssetCurrentStatus 枚举）=====
// P3-03:后端 outasset_current_status 为 read_only 直取资产 8 态,故与 ASSET_STATUS_MAP
// 完全同集——按 DR-1 收敛为别名,禁止两处独立维护(原 4 键缺失 in_store/broken/repairing/lost)。
export const OUTASSET_STATUS_MAP = ASSET_STATUS_MAP

// ===== 审批状态映射 =====
export const APPROVAL_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  pending: { label: '待审批', type: 'warning' },
  approved: { label: '已通过', type: 'success' },
  rejected: { label: '已拒绝', type: 'danger' },
}

// ===== 支付记录审核状态映射（M-33 收编 ContractPaymentRecord 内联映射；键集与 APPROVAL_STATUS_MAP 不同，禁止合并） =====
export const PAYMENT_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  pending: { label: '待审核', type: 'warning' },
  approved: { label: '已审核', type: 'success' },
  deleted: { label: '已删除', type: 'info' },
}

// ===== 通知域映射（批次4b C-16 收编 NotificationBell/NotificationList 内联映射；裁决 2026-11-10：类型色以 NotificationList 列表页为准） =====
export const NOTIFICATION_TYPE_COLOR_MAP: Record<
  string,
  'success' | 'warning' | 'danger' | 'info' | 'primary'
> = {
  approval: 'primary',
  status_change: 'success',
  system: 'info',
}

export const NOTIFICATION_TYPE_LABEL_MAP: Record<string, string> = {
  approval: '审批',
  status_change: '状态变更',
  system: '系统',
}

export const NOTIFICATION_PRIORITY_COLOR_MAP: Record<
  string,
  'success' | 'warning' | 'danger' | 'info' | 'primary'
> = {
  high: 'danger',
  medium: 'warning',
  low: 'info',
}

/** 获取通知类型 tag 颜色（未知键回退 info） */
export function getNotificationTagType(type: string) {
  return NOTIFICATION_TYPE_COLOR_MAP[type] || 'info'
}

/** 获取通知类型文本（未知键回退原值） */
export function getNotificationTypeLabel(type: string) {
  return NOTIFICATION_TYPE_LABEL_MAP[type] || type
}

/** 获取通知优先级 tag 颜色（未知键回退 info） */
export function getNotificationPriorityTagType(priority: string) {
  return NOTIFICATION_PRIORITY_COLOR_MAP[priority] || 'info'
}

// ===== 支付方式映射（批次4b C-16 域2 收编 ContractPaymentRecord paymentMethodMap；键集与 PAYMENT_STATUS_MAP 不相交，禁止混用） =====
export const PAYMENT_METHOD_MAP: Record<string, string> = {
  bank_transfer: '银行转账',
  cash: '现金',
  check: '支票',
  other: '其他',
}

/** 获取支付方式文本（未知键回退原值，交组件 fallback 展示） */
export function getPaymentMethodText(method: string) {
  return PAYMENT_METHOD_MAP[method] || method
}

// ===== 仓储导入仓库名映射（批次4b C-16 域3 收编 StorageBatchImport 函数内映射；裁决 2026-11-10：收编新域 map） =====
export const STORAGE_NAME_TO_CODE_MAP: Record<string, string> = {
  新货仓库: 'newasset',
  回收仓库: 'recycle',
  待报废仓库: 'damaged',
}

/**
 * 仓库类型值转换（逐字等值原 StorageBatchImport.normalizeStorageType）：
 * 支持中文（新货仓库/回收仓库/待报废仓库）或英文（newasset/recycle/damaged）输入，
 * 统一转换为英文枚举值；空/未知回退 'newasset'（导入容错默认值）。
 */
export function normalizeStorageTypeCode(value: string | undefined): string {
  const trimmed = value?.trim() ?? ''
  if (trimmed === '') return 'newasset'
  if (['newasset', 'recycle', 'damaged'].includes(trimmed)) {
    return trimmed
  }
  return STORAGE_NAME_TO_CODE_MAP[trimmed] || 'newasset'
}

// ===== 维修状态映射（对齐 RepairAsset.RepairStatus 枚举） =====
export const REPAIR_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  in_progress: { label: '维修中', type: 'warning' },
  completed: { label: '已完成', type: 'success' },
  failed: { label: '维修失败', type: 'danger' },
}

// ===== 合同状态映射（对齐 ContractStatus 枚举，中文标签见数据字典） =====
export const CONTRACT_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  purchasing: { label: '供货中', type: 'warning' },
  purchase_finished: { label: '供货完成', type: 'primary' },
  receive_check: { label: '到货验收', type: 'warning' },
  initial_check: { label: '初步验收', type: 'warning' },
  project_settlement: { label: '结算中', type: 'warning' },
  settlement_done: { label: '结算完成', type: 'success' },
  final_check: { label: '最终验收', type: 'warning' },
  project_finished: { label: '项目结束', type: 'success' },
}

// ===== 硬盘状态映射（对齐 HardDiskStatus 枚举） =====
export const HARD_DISK_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  active: { label: '正常', type: 'success' },
  repair: { label: '维修中', type: 'warning' },
  scrap: { label: '已报废', type: 'danger' },
  lost: { label: '已遗失', type: 'danger' },
  damaged: { label: '已损坏', type: 'danger' },
}

// ===== 员工状态映射 =====
export const EMPLOYEE_STATUS_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  active: { label: '在职', type: 'success' },
  left: { label: '离职', type: 'warning' },
  retirement: { label: '退休', type: 'info' },
}

// ===== 资产分类映射 =====
export const ASSET_TYPE_MAP: Record<
  string,
  { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' }
> = {
  electronic: { label: '电子设备', type: 'primary' },
  furniture: { label: '办公家具', type: 'success' },
  vehicle: { label: '交通工具', type: 'warning' },
  other: { label: '其他', type: 'info' },
}

/**
 * 通用状态映射获取函数
 * @param status 状态值
 * @param map 状态映射表
 * @returns { label, type } 或默认值
 */
export function getStatusInfo(
  status: string | null | undefined,
  map: Record<string, { label: string; type: string }>,
  warnOnUnknown = true,
): { label: string; type: 'success' | 'warning' | 'danger' | 'info' | 'primary' } {
  if (status == null || status === '') {
    return { label: '未知', type: 'info' }
  }
  const info = map[status]
  if (info) {
    return {
      label: info.label,
      type: info.type as 'success' | 'warning' | 'danger' | 'info' | 'primary',
    }
  }
  // 【MA-20】单点告警: 直调函数绕过 StatusTag 告警点时仍留痕(默认开,StatusTag 传 false 防重复)
  if (warnOnUnknown) {
    logWarn('utils/statusMapping', `[statusMapping] 未知状态键 "${status}"`)
  }
  return { label: status || '未知', type: 'info' }
}

/** 获取资产状态标签类型 */
export function getAssetStatusTagType(status: string) {
  return getStatusInfo(status, ASSET_STATUS_MAP).type
}

/** 获取资产状态文本 */
export function getAssetStatusText(status: string) {
  return getStatusInfo(status, ASSET_STATUS_MAP).label
}

/** 获取审批状态标签类型 */
export function getApprovalStatusTagType(status: string) {
  return getStatusInfo(status, APPROVAL_STATUS_MAP).type
}

/** 获取审批状态文本 */
export function getApprovalStatusText(status: string) {
  return getStatusInfo(status, APPROVAL_STATUS_MAP).label
}

/** 获取支付记录审核状态标签类型（M-33 收编 ContractPaymentRecord 内联映射） */
export function getPaymentStatusTagType(status: string) {
  return getStatusInfo(status, PAYMENT_STATUS_MAP).type
}

/** 获取支付记录审核状态文本 */
export function getPaymentStatusText(status: string) {
  return getStatusInfo(status, PAYMENT_STATUS_MAP).label
}

/** 获取维修状态标签类型 */
export function getRepairStatusTagType(status: string) {
  return getStatusInfo(status, REPAIR_STATUS_MAP).type
}

/** 获取维修状态文本 */
export function getRepairStatusText(status: string) {
  return getStatusInfo(status, REPAIR_STATUS_MAP).label
}

/** 获取合同状态标签类型 */
export function getContractStatusTagType(status: string) {
  return getStatusInfo(status, CONTRACT_STATUS_MAP).type
}

/** 获取合同状态文本 */
export function getContractStatusText(status: string) {
  return getStatusInfo(status, CONTRACT_STATUS_MAP).label
}

/** 获取硬盘状态标签类型 */
export function getHardDiskStatusTagType(status: string) {
  return getStatusInfo(status, HARD_DISK_STATUS_MAP).type
}

/** 获取硬盘状态文本 */
export function getHardDiskStatusText(status: string) {
  return getStatusInfo(status, HARD_DISK_STATUS_MAP).label
}

/** 获取出库状态标签类型 */
export function getOutAssetStatusTagType(status: string) {
  return getStatusInfo(status, OUTASSET_STATUS_MAP).type
}

/** 获取出库状态文本 */
export function getOutAssetStatusText(status: string) {
  return getStatusInfo(status, OUTASSET_STATUS_MAP).label
}

/** 获取员工状态标签类型 */
export function getEmployeeStatusTagType(status: string) {
  return getStatusInfo(status, EMPLOYEE_STATUS_MAP).type
}

/** 获取员工状态文本 */
export function getEmployeeStatusText(status: string) {
  return getStatusInfo(status, EMPLOYEE_STATUS_MAP).label
}

// ===== 状态颜色映射（用于图表等需要 hex 值的场景） =====
// F1: 主色 #2B5FD7, F2: 成功 #52C41A, 警告 #FAAD14, 危险 #FF4D4F
export const STATUS_COLOR_MAP: Record<string, string> = {
  success: '#52C41A',
  primary: '#2B5FD7',
  warning: '#FAAD14',
  danger: '#FF4D4F',
  info: '#909399',
}

/** 获取状态对应的 hex 颜色值 */
export function getStatusColor(status: string): string {
  const info = getStatusInfo(status, ASSET_STATUS_MAP)
  return STATUS_COLOR_MAP[info.type] || STATUS_COLOR_MAP.info
}

/**
 * [新增] 资产状态 → 图表颜色映射
 * 从 ASSET_STATUS_MAP + STATUS_COLOR_MAP 推导，确保与标签颜色语义一致。
 * 用于 ECharts 环形图扇区着色，避免在 Store/组件中重复定义颜色值（DR-4）。
 */
export const ASSET_STATUS_CHART_COLORS: Record<string, string> = {
  [AssetCurrentStatus.IN_STORE]: STATUS_COLOR_MAP.success, // 在库 → 绿色
  [AssetCurrentStatus.IN_USE]: STATUS_COLOR_MAP.primary, // 在用 → 蓝色
  [AssetCurrentStatus.RECYCLED_PENDING]: '#13C2C2', // 已回收待发放 → 青色
  [AssetCurrentStatus.BROKEN]: STATUS_COLOR_MAP.danger, // 已损坏 → 红色
  [AssetCurrentStatus.REPAIRING]: STATUS_COLOR_MAP.warning, // 维修中 → 橙色
  [AssetCurrentStatus.LOST]: '#F759AB', // 已遗失 → 品红
  [AssetCurrentStatus.DAMAGED]: '#FA8C16', // 待报废 → 深橙
  [AssetCurrentStatus.SCRAPPED]: STATUS_COLOR_MAP.info, // 已报废 → 灰色
}

/**
 * @file 审计日志 Store，只读模块，支持筛选和分页查询
 * @module stores/auditLogStore
 * @exports
 *   - useAuditLogStore: 审计日志状态 Store
 * @callers
 *   - components/componentsdetails/AuditLogDetails.vue（间接引用）
 *   - components/componentsdetails/detils/AuditLogDetail.vue
 * @dependsOn
 *   - api/auditLog: 审计日志 API 接口
 *   - types/auditlog: 审计日志类型定义
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { auditLogAPI } from '@/api/auditLog'
import type { AuditLog, AuditLogQueryParams, AuditLogListResponse } from '@/types/auditlog'
import type { BlobDownload } from '@/api/request'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'
import { createRequestSequence } from '@/utils/requestSequence'

export const useAuditLogStore = defineStore('auditLog', () => {
  // ===== 状态 =====
  const loading = ref(false)
  const tableData = ref<AuditLog[]>([])
  const currentPage = ref(1)
  const pageSize = ref(DEFAULT_PAGE_SIZE)
  const total = ref(0)

  // ===== 筛选条件 =====
  const filterForm = ref<AuditLogQueryParams>({
    app_label: '',
    operation_type: '',
    operator_jobcode: '',
    record_code: '',
  })
  const dateRange = ref<[string, string] | null>(null)

  // ===== 数据加载 =====
  // [M-17] 请求序号：仅最新请求的响应写入状态，丢弃慢响应防止覆盖新数据
  // 范式同 createEntityStore listRequestSeq
  const loadDataSeq = createRequestSequence()

  async function loadData(onError?: () => void) {
    const seq = loadDataSeq.next()
    loading.value = true
    try {
      const params: AuditLogQueryParams = {
        page: currentPage.value,
        page_size: pageSize.value,
      }
      if (filterForm.value.app_label) params.app_label = filterForm.value.app_label
      if (filterForm.value.operation_type) params.operation_type = filterForm.value.operation_type
      if (filterForm.value.operator_jobcode)
        params.operator_jobcode = filterForm.value.operator_jobcode
      if (filterForm.value.record_code) params.record_code = filterForm.value.record_code
      if (dateRange.value) {
        params.start_date = dateRange.value[0]
        params.end_date = dateRange.value[1]
      }
      const response: AuditLogListResponse = await auditLogAPI.getAuditLogs(params)
      if (!loadDataSeq.isCurrent(seq)) return // 过期响应：被更新请求取代，跳过状态写回
      tableData.value = response.results
      total.value = response.count
    } catch {
      if (!loadDataSeq.isCurrent(seq)) return // 过期响应：跳过错误回调
      // 错误由调用方处理（组件可通过 onError 回调提示）
      onError?.()
    } finally {
      if (loadDataSeq.isCurrent(seq)) loading.value = false
    }
  }

  // ===== 筛选操作 =====
  function handleFilter(onError?: () => void) {
    currentPage.value = 1
    loadData(onError)
  }

  function handleReset(onError?: () => void) {
    filterForm.value = {
      app_label: '',
      operation_type: '',
      operator_jobcode: '',
      record_code: '',
    }
    dateRange.value = null
    handleFilter(onError)
  }

  // ===== 分页操作 =====
  function handleSizeChange(onError?: () => void) {
    currentPage.value = 1
    loadData(onError)
  }

  function handleCurrentChange(onError?: () => void) {
    loadData(onError)
  }

  // ===== 导出数据获取 =====
  /**
   * [P4/D-5] 拉取全部符合条件的审计日志（分页循环直到取满，修复旧实现「只取第一页 100 条」死接口）。
   * 每页 page_size=100（与后端 MAX_PAGE_SIZE 对齐，超限静默钳位）；按首页 response.count 计算
   * 所需页数并加 FETCH_ALL_MAX_PAGES 上限保护（防服务端 count 异常导致死循环）。
   */
  const FETCH_ALL_PAGE_SIZE = 100
  const FETCH_ALL_MAX_PAGES = 500 // 500 × 100 = 50000 条上限，远超实际审计量
  async function fetchAllData(overrides?: Partial<AuditLogQueryParams>): Promise<AuditLog[]> {
    const baseParams: AuditLogQueryParams = {
      page_size: FETCH_ALL_PAGE_SIZE,
      ...(filterForm.value.app_label && { app_label: filterForm.value.app_label }),
      ...(filterForm.value.operation_type && { operation_type: filterForm.value.operation_type }),
      ...(filterForm.value.operator_jobcode && {
        operator_jobcode: filterForm.value.operator_jobcode,
      }),
      ...(filterForm.value.record_code && { record_code: filterForm.value.record_code }),
      ...(dateRange.value && { start_date: dateRange.value[0], end_date: dateRange.value[1] }),
      ...overrides,
    }
    const all: AuditLog[] = []
    for (let page = 1; page <= FETCH_ALL_MAX_PAGES; page++) {
      const response: AuditLogListResponse = await auditLogAPI.getAuditLogs({
        ...baseParams,
        page,
      })
      const pageResults = response.results ?? []
      all.push(...pageResults)
      // 取满即停：本页不足一页 或 已累计到 count
      if (pageResults.length < FETCH_ALL_PAGE_SIZE || all.length >= (response.count ?? 0)) break
    }
    return all
  }

  // ===== 日志详情 =====
  async function getAuditLogByLoggingId(loggingId: string): Promise<AuditLog> {
    return auditLogAPI.getAuditLogByLoggingId(loggingId)
  }

  return {
    // 状态
    loading,
    tableData,
    currentPage,
    pageSize,
    total,
    filterForm,
    dateRange,
    // 操作
    loadData,
    handleFilter,
    handleReset,
    handleSizeChange,
    handleCurrentChange,
    fetchAllData,
    getAuditLogByLoggingId,
  }
})

/** P2-04: 服务端 Excel 导出（经 store 层消费，满足 no-restricted-imports 分层约束） */
export function auditLogExportExcel(params: Record<string, unknown>): Promise<BlobDownload> {
  return auditLogAPI.exportExcel(params)
}

<!--
  ContractOfDetails.vue
  合同详情页面
  功能：展示合同完整信息，支持导出 Excel
-->
<template>
  <div class="contract-detail-page" v-loading="isLoading" element-loading-text="加载中...">
    <div class="child-page-header">
      <h1 class="page-title">{{ contractDetails?.contract_name || '未知合同' }} - 合同详情</h1>
      <div class="action-buttons">
        <el-button type="primary" :icon="Back" @click="handleBack">返回</el-button>
        <el-button type="warning" :icon="Download" @click="handleExport">导出</el-button>
      </div>
    </div>

    <div class="child-page-content">
      <el-card class="main-info-card" v-if="contractDetails">
        <template #header>
          <div class="section-header">
            <el-icon><Document /></el-icon>
            <span class="section-title">基本信息</span>
          </div>
        </template>
        <div class="info-grid">
          <div class="info-column">
            <div class="info-item">
              <span class="info-label">合同唯一标识</span>
              <span class="info-value">{{ contractDetails.recordcode || 'N/A' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">合同编码</span>
              <span class="info-value">{{ contractDetails.contract_code || 'N/A' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">合同名称：</span>
              <span class="info-value">{{ contractDetails.contract_name || 'N/A' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">合同类型：</span>
              <span class="info-value">{{
                getContractTypeText(contractDetails.contract_type)
              }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">供应商：</span
              ><span class="info-value">{{ contractDetails.supplier_name || 'N/A' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">质保年限：</span>
              <span class="info-value">{{ contractDetails.contract_warranty_period ?? '-' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">合同金额：</span>
              <span class="info-value price"
                >¥{{ formatNumber(contractDetails.contract_amount) }}</span
              >
            </div>
          </div>
          <div class="info-column">
            <div class="info-item">
              <span class="info-label">签订日期：</span>
              <span class="info-value">{{ formatDate(contractDetails.contract_start_date) }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">合同状态：</span>
              <el-tag
                :type="getContractStatusTagType(contractDetails.contract_status || '')"
                size="default"
              >
                {{ getContractStatusText(contractDetails.contract_status || '') }}
              </el-tag>
            </div>
            <div class="info-item">
              <span class="info-label">结算价格：</span>
              <span class="info-value price"
                >¥{{ formatNumber(contractDetails.settlemented_price) }}</span
              >
            </div>
            <div class="info-item">
              <span class="info-label">初验日期：</span>
              <span class="info-value">{{ formatDate(contractDetails.initial_check_date) }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">终验日期：</span>
              <span class="info-value">{{ formatDate(contractDetails.final_check_date) }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">已支付金额：</span
              ><span class="info-value price"
                >¥{{ formatNumber(contractDetails.amount_paid) }}</span
              >
            </div>
          </div>
        </div>
        <div class="info-item full-width">
          <span class="info-label">最后更新时间：</span>
          <span class="info-value">{{ formatDate(contractDetails.updated_at) || '' }}</span>
        </div>
        <div class="info-item full-width">
          <span class="info-label">支付记录：</span>
          <span class="info-value">
            <template
              v-if="contractDetails.paid_record && typeof contractDetails.paid_record !== 'string'"
            >
              共 {{ contractDetails.paid_record.payments?.length || 0 }} 笔，已支付 ¥{{
                formatNumber(contractDetails.paid_record.total_paid || 0)
              }}
            </template>
            <template v-else>-</template>
          </span>
        </div>
      </el-card>
      <div v-else-if="!isLoading"><el-empty description="未找到合同详情数据" /></div>
    </div>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ContractOfDetails' })

import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Back, Download, Document } from '@element-plus/icons-vue'
import { useContractStore } from '@/stores/contractStore'
import { useExcelExport } from '@/composables/useExcelExport'
import type { Contract } from '@/types/contract'
import type { ColumnConfig } from '@/utils/excelExporter'
import { formatDate, formatNumber, contractTypeMapping } from '@/utils/Format'
import { getContractStatusText, getContractStatusTagType } from '@/utils/statusMapping'
import { logError } from '@/utils/logger'

// ========== 辅助函数：枚举值转中文 ==========
const getContractTypeText = (value: string | null | undefined): string => {
  if (!value) return '未知'
  return contractTypeMapping[value] || value
}

// ========== 路由与状态 ==========
const route = useRoute()
const router = useRouter()
const contractStore = useContractStore()
const isLoading = ref(true)
const contractDetails = ref<Contract | null>(null)

// ========== 导出配置 ==========
const { exportDetail } = useExcelExport()
const exportColumns: ColumnConfig<Contract>[] = [
  { title: '合同编码', key: 'contract_code', default: '' },
  { title: '合同名称', key: 'contract_name', default: '' },
  {
    title: '合同类型',
    key: 'contract_type',
    default: '',
    formatter: (v) => getContractTypeText(v as string) ?? '',
  },
  { title: '供应商', key: 'supplier_name', default: '' },
  {
    title: '合同金额',
    key: 'contract_amount',
    default: '0',
    formatter: (v) => formatNumber(v as number) || '0',
  },
  {
    title: '签订日期',
    key: 'contract_start_date',
    default: '',
    formatter: (v) => formatDate(v as string) || '',
  },
  { title: '保修期(年)', key: 'contract_warranty_period', default: '0' },
  {
    title: '初验日期',
    key: 'initial_check_date',
    default: '',
    formatter: (v) => formatDate(v as string) || '',
  },
  {
    title: '终验日期',
    key: 'final_check_date',
    default: '',
    formatter: (v) => formatDate(v as string) || '',
  },
  {
    title: '合同状态',
    key: 'contract_status',
    default: '',
    formatter: (v) => getContractStatusText((v as string) || ''),
  },
  {
    title: '结算价格',
    key: 'settlemented_price',
    default: '0',
    formatter: (v) => formatNumber(v as number) || '0',
  },
  {
    title: '已支付金额',
    key: 'amount_paid',
    default: '0',
    formatter: (v) => formatNumber(v as number) || '0',
  },
  { title: '未支付金额', key: 'amount_unpaid', default: '0' },
]

// ========== 加载详情 ==========
const loadContractDetail = async (code: string) => {
  try {
    const detail = await contractStore.getById(code)
    if (!detail) throw new Error('合同不存在')
    contractDetails.value = detail
  } catch (error) {
    logError('components/componentsdetails/detils/ContractOfDetails', '获取合同详情失败:', error)
    ElMessage.error('获取合同详情失败，请重试')
    router.back()
  }
}

onMounted(async () => {
  const code = (route.query.code as string) || (route.params.code as string)
  if (!code) {
    ElMessage.error('缺少合同编码参数')
    router.back()
    return
  }
  await loadContractDetail(code)
  isLoading.value = false
})

// ========== 交互方法 ==========
const handleBack = () => router.go(-1)
const handleExport = async (): Promise<void> => {
  if (!contractDetails.value) {
    ElMessage.warning('暂无数据可导出')
    return
  }
  await exportDetail(
    contractDetails.value,
    exportColumns,
    `合同_${contractDetails.value.contract_code}`,
    '合同详情',
  )
}
</script>

<style lang="scss" scoped>
@use '@/assets/styles/common-forms.scss' as *;

.contract-detail-page {
  @include detail-container();
  padding: 24px;
  background-color: var(--background-color);
}
.child-page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 24px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border-color-light);
}
.page-title {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.action-buttons {
  display: flex;
  gap: 12px;
  align-items: center;
}
.child-page-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.main-info-card {
  @include info-card();
  width: 100%;
  margin-bottom: 0;
}
.section-header {
  // card-header 样式（与 info-card mixin 内的 .card-header 一致）
  display: flex;
  align-items: center;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-dark);
  padding: 12px 16px;
  background-color: var(--card-background-light);
  border-bottom: 1px solid var(--border-color-light);
}
// P6-3/W-4 例外（2026-12-15 核查登记）：本文件 .section-header 为仿 info-card 的手写块
// （:282-292，--text-dark / 12px 16px / 平涂背景，未 @include card-header），
// 改用 card-header mixin 会造成视觉变化，故保留本地 4px 缩进块，不随 D 家族其余 5 文件归并。
.section-title {
  margin-left: 4px;
}
.info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 20px;
  margin-top: 16px;
}
.info-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.info-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border-color-lightest);
}
.info-label {
  min-width: 120px;
  font-weight: 600;
  color: var(--text-primary);
  flex-shrink: 0;
}
.info-value {
  flex: 1;
  color: var(--text-regular);
  word-break: break-word;
  &.price {
    font-weight: 500;
    color: var(--color-warning-light);
  }
}
.full-width {
  grid-column: 1 / -1;
  margin-top: 8px;
}
@media (max-width: 768px) {
  .contract-detail-page {
    padding: 16px;
  }
  .child-page-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
  .action-buttons {
    width: 100%;
    justify-content: flex-start;
    flex-wrap: wrap;
  }
  .info-grid {
    grid-template-columns: 1fr;
  }
}
</style>

<!--
  UnregisteredAssetBatchImport.vue
  未登记资产批量导入页面
  功能：上传 Excel → 数据预览与验证 → 并发批量提交
  包含：导出模板 + 导入格式参考卡片（展示示例与规范）
-->
<template>
  <div class="batch-import">
    <el-card class="box-card">
      <template #header>
        <div class="card-header">
          <el-icon><Upload /></el-icon>
          <span>未登记资产批量导入</span>
        </div>
      </template>

      <div class="upload-actions">
        <el-upload
          ref="uploadRef"
          :auto-upload="false"
          :on-change="handleFileChange"
          :limit="1"
          :on-exceed="warnSingleFileExceeded"
          accept=".xlsx,.xls"
          :file-list="fileList"
          class="upload-section"
        >
          <el-button type="primary" :icon="Upload">选择 Excel 文件</el-button>
          <template #tip>
            <div class="upload-tip">仅支持 .xlsx / .xls，首行为表头（中文列名）</div>
          </template>
        </el-upload>
        <el-button type="warning" @click="handleExportTemplate">导出模板</el-button>
      </div>

      <BatchImportGuideCard
        :header-examples="headerExamples"
        :example-rows="exampleRows"
        :example-columns="exampleColumns"
        :notices="[
          '场景类型、发现日期、发现地点、资产名称为必填项',
          '场景类型可选值：s1_no_record / s2_no_outasset / s3_status_mismatch',
          'S2/S3 场景下，关联资产编码为必填项',
          '日期格式统一为 YYYY-MM-DD',
          'Excel 首行必须与「表头说明」中的中文列名完全一致',
          '导入前建议先「导出模板」，在模板基础上填写数据',
        ]"
      />

      <div v-if="previewData.length > 0" class="preview-table">
        <h3 class="section-title">
          数据预览 ({{ previewData.length }} 条，有效 {{ validDataCount }} 条)
        </h3>
        <el-table :data="previewData" border stripe max-height="500">
          <el-table-column label="验证" width="80" align="center">
            <template #default="{ row }">
              <el-tag :type="validationTagType(row)" size="small">
                {{ validationTagText(row) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="场景类型" prop="data.scenario_type" width="140" />
          <el-table-column label="发现日期" prop="data.discovery_date" width="110" />
          <el-table-column label="发现地点" prop="data.discovery_location" width="120" />
          <el-table-column label="资产名称" prop="data.asset_name" width="120" />
          <el-table-column label="资产品牌" prop="data.asset_brand" width="100" />
          <el-table-column label="资产规格型号" prop="data.asset_specification" width="120" />
          <el-table-column label="资产类型编码" prop="data.asset_type_code" width="120" />
          <el-table-column
            v-if="canViewPurchasePrice"
            label="预估价值"
            prop="data.estimated_value"
            width="100"
          />
          <el-table-column label="关联资产编码" prop="data.related_asset_code" width="120" />
          <el-table-column label="目标仓库编码" prop="data.target_storage_code" width="120" />
          <el-table-column label="处理描述" prop="data.handle_description" show-overflow-tooltip />
          <el-table-column label="错误信息" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">
              <span v-if="row.validationStatus === 'error'" class="error-text">
                {{ row.validationErrorSummary }}
              </span>
              <span v-else-if="row.submitStatus === 'error'" class="error-text">
                {{ row.submitError || '提交失败' }}
              </span>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="form-actions">
        <el-button
          type="success"
          :loading="isSubmitting"
          :disabled="validDataCount === 0"
          @click="handleSubmit"
        >
          提交有效数据 ({{ validDataCount }})
        </el-button>
        <el-button @click="handleClear">清空</el-button>
        <el-button type="info" @click="goBack">返回</el-button>
      </div>
    </el-card>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'UnregisteredAssetBatchImport' })

import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { UploadFile } from 'element-plus'
import { Upload } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'
import { useBatchImport } from '@/composables/useBatchImport'
import { downloadExcelTemplate } from '@/utils/batchImport/templateExport'
import {
  validationTagType,
  validationTagText,
  warnSingleFileExceeded,
  type HeaderExample,
  type ExampleColumn,
} from '@/utils/batchImportHelpers'
import BatchImportGuideCard from '@/components/commoncomponents/BatchImportGuideCard.vue'
import { useUnregisteredAssetStore } from '@/stores/unregisteredAssetStore'
import { usePurchasePriceVisibility } from '@/composables/usePurchasePriceVisibility'
import type { UnregisteredAssetCreateForm } from '@/types/unregisteredasset'
import { ScenarioType } from '@/types/unregisteredasset'
import type { BatchImportConfig } from '@/utils/batchImport/types'
import type { UnregisteredAssetExcelRow } from '@/types/batch-import'
import {
  requireEnum,
  requireDate,
  requireNonEmpty,
  optionalNumber,
  cleanExcelString,
  trimmedOrNull,
} from '@/utils/batchImport/validation'

/** 合法场景类型枚举（validateItem 与 requireEnum 共用，避免重复构造） */
const VALID_SCENARIOS = [
  ScenarioType.S1_NO_RECORD,
  ScenarioType.S2_NO_OUTASSET,
  ScenarioType.S3_STATUS_MISMATCH,
] as const

/** 是否存在可解析的数值（三重否定判断收敛，transformToApiData estimated_value 用） */
function hasNumberValue(v: string | number | null | undefined): boolean {
  return v !== undefined && v !== null && v !== ''
}

// ===== 状态与实例 =====
const router = useRouter()
const unregisteredAssetStore = useUnregisteredAssetStore()
const fileList = ref<File[]>([])

// ===== BF-251：采购单价可见性（预览列隐藏；解析/提交/模板/示例保留——输入侧允许提交） =====
const { canViewPurchasePrice } = usePurchasePriceVisibility()

// ===== 批量导入配置 =====
const importConfig: BatchImportConfig<UnregisteredAssetExcelRow, UnregisteredAssetCreateForm> = {
  entityName: '未登记资产',
  excelHeaderMap: {
    场景类型: 'scenario_type',
    发现日期: 'discovery_date',
    发现地点: 'discovery_location',
    资产名称: 'asset_name',
    资产品牌: 'asset_brand',
    资产规格型号: 'asset_specification',
    资产类型编码: 'asset_type_code',
    预估价值: 'estimated_value',
    关联资产编码: 'related_asset_code',
    目标仓库编码: 'target_storage_code',
    处理描述: 'handle_description',
  },
  requiredFields: ['scenario_type', 'discovery_date', 'discovery_location', 'asset_name'],
  validateItem: (item: UnregisteredAssetExcelRow) => {
    const errors: Record<string, string> = {}
    // 场景类型校验
    requireEnum(
      cleanExcelString(item.scenario_type),
      'scenario_type',
      '场景类型不能为空',
      VALID_SCENARIOS,
      '场景类型非法，可选：s1_no_record / s2_no_outasset / s3_status_mismatch',
      errors,
    )
    requireDate(
      item.discovery_date,
      'discovery_date',
      '发现日期不能为空',
      '发现日期格式应为 YYYY-MM-DD',
      errors,
    )
    requireNonEmpty(item.discovery_location, 'discovery_location', '发现地点不能为空', errors)
    requireNonEmpty(item.asset_name, 'asset_name', '资产名称不能为空', errors)
    // S2/S3 场景下关联资产编码必填
    if (
      (item.scenario_type === ScenarioType.S2_NO_OUTASSET ||
        item.scenario_type === ScenarioType.S3_STATUS_MISMATCH) &&
      !item.related_asset_code?.trim()
    ) {
      errors.related_asset_code = '当前场景下关联资产编码为必填项'
    }
    optionalNumber(item.estimated_value, 'estimated_value', '预估价值必须为非负数字', errors)
    return { valid: Object.keys(errors).length === 0, errors }
  },
  transformToApiData: (row: UnregisteredAssetExcelRow): UnregisteredAssetCreateForm => ({
    scenario_type: cleanExcelString(row.scenario_type),
    discovery_date: cleanExcelString(row.discovery_date),
    discovery_location: cleanExcelString(row.discovery_location),
    asset_name: cleanExcelString(row.asset_name),
    asset_brand: trimmedOrNull(row.asset_brand),
    asset_specification: trimmedOrNull(row.asset_specification),
    unregistered_asset_type: trimmedOrNull(row.asset_type_code),
    estimated_value: hasNumberValue(row.estimated_value) ? Number(row.estimated_value) : null,
    related_asset: trimmedOrNull(row.related_asset_code),
    unregistered_asset_storage: trimmedOrNull(row.target_storage_code),
    handle_description: trimmedOrNull(row.handle_description),
  }),
  createFn: (data: UnregisteredAssetCreateForm) => unregisteredAssetStore.create(data),
  idField: 'asset_name',
  concurrency: 5,
}

const {
  previewData,
  validDataCount,
  isSubmitting,
  handleFileChange: _handleFileChange,
  submitBatchData,
  clearData,
} = useBatchImport<UnregisteredAssetExcelRow, UnregisteredAssetCreateForm>(importConfig)

const handleFileChange = (uploadFile: UploadFile) => {
  if (uploadFile.raw) {
    _handleFileChange(uploadFile.raw)
  } else {
    ElMessage.error('文件读取失败，请重新选择')
  }
}

// ===== 导出模板（公共工具函数，DR-1 收敛）=====
const handleExportTemplate = async () => {
  const headers = Object.keys(importConfig.excelHeaderMap)
  const exampleRowData: Record<string, string> = {
    场景类型: 's1_no_record',
    发现日期: '2025-06-01',
    发现地点: '3号楼201室',
    资产名称: '联想ThinkPad笔记本',
    资产品牌: '联想',
    资产规格型号: 'ThinkPad T14',
    资产类型编码: 'HW-LAPTOP',
    预估价值: '5999.00',
    关联资产编码: '',
    目标仓库编码: 'STG001',
    处理描述: '盘点时发现未登记资产',
  }
  await downloadExcelTemplate(
    '未登记资产导入模板',
    headers,
    [exampleRowData],
    '未登记资产批量导入模板.xlsx',
  )
}

// ===== 导入格式参考数据 =====
const headerExamples: HeaderExample[] = [
  {
    headerName: '场景类型',
    field: 'scenario_type',
    required: true,
    example: 's1_no_record',
    remark: 's1_no_record/s2_no_outasset/s3_status_mismatch',
  },
  {
    headerName: '发现日期',
    field: 'discovery_date',
    required: true,
    example: '2025-06-01',
    remark: 'YYYY-MM-DD',
  },
  {
    headerName: '发现地点',
    field: 'discovery_location',
    required: true,
    example: '3号楼201室',
    remark: '资产发现的具体位置',
  },
  {
    headerName: '资产名称',
    field: 'asset_name',
    required: true,
    example: '联想ThinkPad笔记本',
    remark: '资产名称',
  },
  {
    headerName: '资产品牌',
    field: 'asset_brand',
    required: false,
    example: '联想',
    remark: '资产品牌（可选）',
  },
  {
    headerName: '资产规格型号',
    field: 'asset_specification',
    required: false,
    example: 'ThinkPad T14',
    remark: '规格型号（可选）',
  },
  {
    headerName: '资产类型编码',
    field: 'asset_type_code',
    required: false,
    example: 'HW-LAPTOP',
    remark: '关联资产类型编码（可选）',
  },
  {
    headerName: '预估价值',
    field: 'estimated_value',
    required: false,
    example: '5999.00',
    remark: '非负数字（可选）',
  },
  {
    headerName: '关联资产编码',
    field: 'related_asset_code',
    required: false,
    example: 'ASSET-001',
    remark: 'S2/S3场景必填',
  },
  {
    headerName: '目标仓库编码',
    field: 'target_storage_code',
    required: false,
    example: 'STG001',
    remark: '目标仓库编码（可选）',
  },
  {
    headerName: '处理描述',
    field: 'handle_description',
    required: false,
    example: '盘点时发现',
    remark: '处理描述（可选）',
  },
]

const exampleColumns: ExampleColumn[] = [
  { prop: 'scenario_type', label: '场景类型' },
  { prop: 'discovery_date', label: '发现日期' },
  { prop: 'discovery_location', label: '发现地点' },
  { prop: 'asset_name', label: '资产名称' },
  { prop: 'asset_brand', label: '资产品牌' },
  { prop: 'asset_specification', label: '资产规格型号' },
  { prop: 'asset_type_code', label: '资产类型编码' },
  { prop: 'estimated_value', label: '预估价值' },
  { prop: 'related_asset_code', label: '关联资产编码' },
  { prop: 'target_storage_code', label: '目标仓库编码' },
  { prop: 'handle_description', label: '处理描述' },
]

const exampleRows = [
  {
    scenario_type: 's1_no_record',
    discovery_date: '2025-06-01',
    discovery_location: '3号楼201室',
    asset_name: '联想ThinkPad笔记本',
    asset_brand: '联想',
    asset_specification: 'ThinkPad T14',
    asset_type_code: 'HW-LAPTOP',
    estimated_value: '5999.00',
    related_asset_code: '',
    target_storage_code: 'STG001',
    handle_description: '盘点时发现未登记资产',
  },
  {
    scenario_type: 's2_no_outasset',
    discovery_date: '2025-05-20',
    discovery_location: '5号楼会议室',
    asset_name: '戴尔显示器',
    asset_brand: '戴尔',
    asset_specification: 'U2722D',
    asset_type_code: 'HW-MONITOR',
    estimated_value: '3200.00',
    related_asset_code: 'ASSET-002',
    target_storage_code: 'STG002',
    handle_description: '有资产记录但无出库记录',
  },
]

// ===== 提交与清空 =====
const handleSubmit = async () => {
  const success = await submitBatchData()
  if (success) {
    unregisteredAssetStore.setRefreshFlag(true)
    ElMessage.success('未登记资产导入成功')
  }
}

const handleClear = () => {
  clearData()
  fileList.value = []
}

const goBack = () => {
  router.go(-1)
}
</script>

<style scoped lang="scss">
@use '@/assets/styles/common-forms.scss' as *;
.batch-import {
  padding: 24px;
  .box-card {
    height: 100%;
  }
  .card-header {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: bold;
    color: var(--color-primary-light);
  }
  .upload-actions {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 24px;
    .upload-section {
      flex: 1;
    }
  }
  .upload-tip {
    margin-top: 8px;
    color: var(--text-secondary);
    font-size: 14px;
  }
  .preview-table {
    margin-bottom: 24px;
    .section-title {
      // P6-3 C 家族收敛：六属性单源 @include（batch-preview-section-title）
      @include batch-preview-section-title;
    }
  }
  .error-text {
    color: var(--color-danger-light);
    font-size: 14px;
  }
  .form-actions {
    display: flex;
    gap: 12px;
    justify-content: center;
  }
}
</style>

<!--
  DamagedAssetForm.vue
  待报废资产表单页面（新增/编辑）
  模式判断：route.query.code 存在为编辑模式，否则为新增模式
  功能：
  - 新增待报废资产记录
  - 编辑已有待报废资产记录
  - 资产搜索选择（ScrapableAssetsSearch）
  - 资产名称→资产编码联动（el-autocomplete）
  - 合同名称→合同编码联动（el-autocomplete）
  - 仓库名称→仓库编码联动（el-autocomplete）
  - 表单验证
-->
<template>
  <div class="damaged-asset-form" v-loading="isLoading" element-loading-text="加载中...">
    <!-- 可报废资产搜索组件（新增模式显示）-->
    <ScrapableAssetsSearch
      v-if="!isEditMode"
      @select="handleAssetSearchSelect"
      class="search-component"
    />

    <el-card class="box-card">
      <template #header>
        <div class="card-header">
          <el-icon><EditPen /></el-icon>
          <span>{{ isEditMode ? '待报废资产编码' : '待报废资产录入' }}</span>
        </div>
      </template>

      <el-form
        ref="formRef"
        :model="formData"
        :rules="rules"
        label-width="140px"
        size="default"
        class="full-width-form"
      >
        <el-row :gutter="20">
          <el-col :span="24">
            <h3 class="section-title">待报废资产信息</h3>
          </el-col>

          <!-- 资产名称（联动资产编码） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="资产名称" prop="asset_name_display">
              <el-autocomplete
                v-model="formData.asset_name_display"
                :fetch-suggestions="assetLinkage.fetchSuggestions"
                placeholder="请输入资产名称"
                clearable
                :disabled="isEditMode"
                @select="assetLinkage.handleSelect"
                @change="assetLinkage.handleNameChange"
                @blur="assetLinkage.handleNameBlur"
              >
                <template #default="{ item }">
                  <div>
                    资产名称：{{ item.asset_name }} / 资产编码：{{ item.asset_code }} / 规格型号：{{
                      item.asset_specification || ''
                    }}
                  </div>
                </template>
              </el-autocomplete>
            </el-form-item>
          </el-col>

          <!-- 资产编码（只读回填） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="资产编码" prop="damaged_asset_code">
              <el-input
                v-model="formData.damaged_asset_code"
                placeholder="选择资产名称后自动回塀"
                disabled
              />
            </el-form-item>
          </el-col>

          <!-- 合同名称（联动合同编码） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="合同名称" prop="contract_name_display">
              <el-autocomplete
                v-model="formData.contract_name_display"
                :fetch-suggestions="contractLinkage.fetchSuggestions"
                placeholder="请输入合同名称"
                clearable
                @select="contractLinkage.handleSelect"
                @change="contractLinkage.handleNameChange"
                @blur="contractLinkage.handleNameBlur"
              >
                <template #default="{ item }">
                  <div>合同名称：{{ item.contract_name }} / 合同编码：{{ item.contract_code }}</div>
                </template>
              </el-autocomplete>
            </el-form-item>
          </el-col>

          <!-- 合同编码（只读回填） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="合同编码" prop="damaged_asset_contract_code">
              <el-input
                v-model="formData.damaged_asset_contract_code"
                placeholder="选择合同名称后自动回塀"
                disabled
              />
            </el-form-item>
          </el-col>

          <!-- 仓库名称（联动仓库编码） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="仓库名称" prop="storage_name_display">
              <el-autocomplete
                v-model="formData.storage_name_display"
                :fetch-suggestions="storageLinkage.fetchSuggestions"
                placeholder="请输入仓库名称"
                clearable
                @select="storageLinkage.handleSelect"
                @change="storageLinkage.handleNameChange"
                @blur="storageLinkage.handleNameBlur"
              >
                <template #default="{ item }">
                  <div>
                    仓库名称：{{ item.storage_name }} / 仓库编码：{{ item.storage_code }} /
                    仓库位置：{{ item.storage_address || '' }}
                  </div>
                </template>
              </el-autocomplete>
            </el-form-item>
          </el-col>

          <!-- 仓库编码（只读回填） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="仓库编码" prop="damaged_asset_storage_code">
              <el-input
                v-model="formData.damaged_asset_storage_code"
                placeholder="选择仓库名称后自动回塀"
                disabled
              />
            </el-form-item>
          </el-col>

          <!-- 待报废数量-->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="待报废数量" prop="damaged_asset_number">
              <el-input-number
                v-model="formData.damaged_asset_number"
                :min="1"
                :max="999999"
                placeholder="请输入数量"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>

          <!-- 待报废日期 -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="待报废日期" prop="damaged_date">
              <el-date-picker
                v-model="formData.damaged_date"
                type="date"
                placeholder="请选择待报废日期"
                format="YYYY-MM-DD"
                value-format="YYYY-MM-DD"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>

          <!-- 描述 -->
          <el-col :span="24">
            <el-form-item label="描述" prop="damaged_asset_description">
              <el-input
                type="textarea"
                :rows="3"
                v-model="formData.damaged_asset_description"
                placeholder="请输入描述"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>

        <div class="form-actions">
          <el-button v-if="!isEditMode" @click="resetForm">重置</el-button>
          <el-button type="primary" @click="submitForm" :loading="damagedAssetStore.loading">
            {{ isEditMode ? '保存修改' : '提交报废' }}
          </el-button>
          <el-button type="info" @click="goBack">返回</el-button>
        </div>
      </el-form>
    </el-card>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'DamagedAssetForm' })

import { ref, reactive, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { EditPen } from '@element-plus/icons-vue'
import { useAssetStore } from '@/stores/assetStore'
import { useContractStore } from '@/stores/contractStore'
import { useStorageStore } from '@/stores/storageStore'
import { useDamagedAssetStore } from '@/stores/damagedAssetStore'
import { deepClone } from '@/utils/deepClone'
import { notifyCallerError } from '@/utils/errorHandler'
import type { DamagedAssetCreateForm } from '@/types/damagedasset'
import type { AssetDetail } from '@/types/asset'
import type { Contract } from '@/types/contract'
import type { Storage } from '@/types/storage'
import { useFormLinkage } from '@/composables/useFormLinkage'
import ScrapableAssetsSearch from '@/components/componentsdetails/detils/detilschildcomponents/ScrapableAssetsSearch.vue'
import { logError } from '@/utils/logger'
import { DEFAULT_SUGGESTION_LIMIT } from '@/utils/pagination'

// ===== 状态与实例 =====
const route = useRoute()
const router = useRouter()
const assetStore = useAssetStore()
const contractStore = useContractStore()
const storageStore = useStorageStore()
const damagedAssetStore = useDamagedAssetStore()
const formRef = ref()
const submittingLocal = ref(false)
const isLoading = ref(false)

const isEditMode = ref(!!route.query.code)

// ===== 表单数据 =====
interface FormDataType {
  damaged_asset_code: string
  asset_name_display: string
  damaged_asset_contract_code: string
  contract_name_display: string
  damaged_asset_storage_code: string
  storage_name_display: string
  damaged_asset_number: number
  damaged_date: string
  damaged_asset_description: string
}

const formData = reactive<FormDataType>({
  damaged_asset_code: '',
  asset_name_display: '',
  damaged_asset_contract_code: '',
  contract_name_display: '',
  damaged_asset_storage_code: '',
  storage_name_display: '',
  damaged_asset_number: 1,
  damaged_date: '',
  damaged_asset_description: '',
})

const originalFormData = ref<FormDataType | null>(null)

// ===== 空值兜底助手（P1-4 复杂度收敛：吸收 `||` 分支税，语义与原 `x || ''` 逐字等价）=====
const orEmpty = (v: string | null | undefined): string => v || ''

// ===== 提交数据（仅包含 API 需要的字段）=====
// 【AGENTS规范】固定approval_status='pending'，不提交 approver
// [HALT] FE-C2修复：字段名从 damaged_asset_code 改为 asset_recordcode，与后端Serializer对齐
const submitData = computed<DamagedAssetCreateForm>(() => ({
  asset_recordcode: formData.damaged_asset_code || null,
  damaged_asset_number: formData.damaged_asset_number,
  damaged_date: formData.damaged_date || null,
  approval_status: 'pending',
  approver: null,
  damaged_asset_contract_code: formData.damaged_asset_contract_code || null,
  damaged_asset_storage_code: formData.damaged_asset_storage_code,
  damaged_asset_description: formData.damaged_asset_description || null,
}))

// ===== 表单验证规则 =====
const rules = {
  damaged_asset_storage_code: [{ required: true, message: '请选择仓库', trigger: 'blur' }],
  damaged_asset_number: [
    { required: true, message: '请输入待报废数量', trigger: 'blur' },
    { type: 'number', min: 1, message: '数量必须大于0', trigger: 'blur' },
  ],
}

// ===== 字段联动（DR-1: 消除 3 组重复的 select/change/blur 模式）=====
const assetLinkage = useFormLinkage<AssetDetail>({
  formData,
  displayField: 'asset_name_display',
  codeField: 'damaged_asset_code',
  fetcher: (q) => assetStore.getByName(q),
  getDisplayValue: (item) => String(item.asset_name ?? ''),
  getCodeValue: (item) => String(item.recordcode ?? ''),
})

const contractLinkage = useFormLinkage<Contract>({
  formData,
  displayField: 'contract_name_display',
  codeField: 'damaged_asset_contract_code',
  fetcher: (q) => contractStore.getByName(q),
  getDisplayValue: (item) => String(item.contract_name ?? ''),
  getCodeValue: (item) => String(item.contract_code ?? ''),
})

const storageLinkage = useFormLinkage<Storage>({
  formData,
  displayField: 'storage_name_display',
  codeField: 'damaged_asset_storage_code',
  fetcher: async (q) => {
    // silent：autocomplete 不回写共享 store 列表态（M-05）
    return (
      (await storageStore.getList(
        { search: q, page: 1, page_size: DEFAULT_SUGGESTION_LIMIT },
        { silent: true },
      )) ?? []
    )
  },
  getDisplayValue: (item) => String(item.storage_name ?? ''),
  getCodeValue: (item) => String(item.storage_code ?? ''),
})

// 资产搜索组件回调（专属 ScrapableAssetsSearch，绕过 linkage composable 直接写 formData）
const handleAssetSearchSelect = (asset: AssetDetail) => {
  formData.asset_name_display = asset.asset_name
  formData.damaged_asset_code = orEmpty(asset.recordcode)
  if (asset.asset_storage) {
    formData.storage_name_display = orEmpty(asset.asset_storage.storage_name)
    formData.damaged_asset_storage_code = orEmpty(asset.asset_storage.storage_code)
  }
  if (asset.asset_contract) {
    formData.contract_name_display = orEmpty(asset.asset_contract.contract_name)
    formData.damaged_asset_contract_code = orEmpty(asset.asset_contract.contract_code)
  }
  ElMessage.success(`已选择资产${asset.asset_name}`)
}

/** 回填详情标量字段到表单（loadEditData 拆分之一） */
const fillFormFromDetail = (
  detail: NonNullable<Awaited<ReturnType<typeof damagedAssetStore.getById>>>,
) => {
  // [修复] damaged_asset_code 承载的是资产 recordcode（ASSET-xxx），后端序列化器输出字段为 asset_recordcode
  formData.damaged_asset_code = orEmpty(detail.asset_recordcode)
  formData.asset_name_display = orEmpty(detail.damaged_asset_name)
  formData.damaged_asset_contract_code = orEmpty(detail.damaged_asset_contract_code)
  formData.contract_name_display = orEmpty(detail.damaged_asset_contract_name)
  formData.damaged_asset_storage_code = orEmpty(detail.damaged_asset_storage_code)
  formData.storage_name_display = orEmpty(detail.damaged_asset_storage_name)
  formData.damaged_asset_number = detail.damaged_asset_number
  formData.damaged_date = orEmpty(detail?.damaged_date)
  formData.damaged_asset_description = orEmpty(detail?.damaged_asset_description)
}

/** 名称缺失时的 Store 联动查询（每段失败不阻塞，loadEditData 拆分之二） */
const lookupAssetName = async (recordcode: string) => {
  try {
    const asset = await assetStore.getById(recordcode)
    if (asset) formData.asset_name_display = asset.asset_name
  } catch {
    // 查询失败不阻塞
  }
}

const lookupContractName = async (code: string) => {
  try {
    const contract = (await contractStore.getByName(code))[0]
    if (contract) formData.contract_name_display = contract.contract_name
  } catch {
    // 查询失败不阻塞
  }
}

const lookupStorageName = async (code: string) => {
  try {
    const storage = await storageStore.getById(code)
    if (storage) formData.storage_name_display = storage.storage_name
  } catch {
    // 查询失败不阻塞
  }
}

/** 三个关联名称的联动补查（loadEditData 拆分之三） */
const lookupMissingNames = async (
  detail: NonNullable<Awaited<ReturnType<typeof damagedAssetStore.getById>>>,
) => {
  if (!detail.damaged_asset_name && detail.asset_recordcode) {
    await lookupAssetName(detail.asset_recordcode)
  }
  if (!detail.damaged_asset_contract_name && detail.damaged_asset_contract_code) {
    await lookupContractName(detail.damaged_asset_contract_code)
  }
  if (!detail.damaged_asset_storage_name && detail.damaged_asset_storage_code) {
    await lookupStorageName(detail.damaged_asset_storage_code)
  }
}

// ===== 编辑模式：加载现有数据=====
const loadEditData = async (code: string) => {
  isLoading.value = true
  try {
    const detail = await damagedAssetStore.getById(code)
    if (!detail) {
      ElMessage.error('未找到对应待报废资产记录')
      router.back()
      return
    }
    fillFormFromDetail(detail)
    // 如果后端未返回名称，尝试通过 Store 联动查询
    await lookupMissingNames(detail)
    originalFormData.value = deepClone(formData)
  } catch (error) {
    logError(
      'components/componentsdetails/detils/DamagedAssetForm',
      '加载待报废资产详情失败',
      error,
    )
    // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
    notifyCallerError(error, '加载数据失败，请刷新重试')
    router.back()
  } finally {
    isLoading.value = false
  }
}

/** 提交失败的用户提示（P1-4：从 submitForm 抽出，吸收 axios/Error 分支税） */
const notifySubmitError = (error: unknown) => {
  // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次（后端业务消息优先）
  notifyCallerError(error, '操作失败，请重试')
  logError('components/componentsdetails/detils/DamagedAssetForm', '待报废资产提交失败', error)
}

/** 编辑模式是否发生实际变更（与原始快照逐键比对，无变更时阻止提交） */
const hasEdits = (): boolean => {
  if (!isEditMode.value || !originalFormData.value) return false
  return Object.keys(formData).some(
    (key) =>
      (formData as Record<string, unknown>)[key] !==
      (originalFormData.value as Record<string, unknown>)[key],
  )
}

// ===== 提交表单 =====
const submitForm = () => {
  formRef.value.validate(async (valid: boolean) => {
    if (!valid) {
      ElMessage.error('请完善必填信息！')
      return
    }
    // 编辑模式下检查是否有修改
    if (isEditMode.value && originalFormData.value && !hasEdits()) {
      ElMessage.info('数据未修改，无需提交')
      return
    }
    // 双击守卫：置位紧贴 try，避免提前 return 跳过 finally 锁死表单
    if (submittingLocal.value) return
    submittingLocal.value = true
    try {
      if (isEditMode.value) {
        // 编辑模式：submitData 的 asset_recordcode 为资产编码，定位键另需 recordcode
        await damagedAssetStore.update({
          ...submitData.value,
          recordcode: route.query.code as string,
        })
        ElMessage.success('待报废资产修改成功！')
      } else {
        await damagedAssetStore.create(submitData.value)
        ElMessage.success('待报废资产录入成功！')
      }
      damagedAssetStore.setRefreshFlag(true)
      router.push({ name: 'DamagedAssetDetails' })
    } catch (error: unknown) {
      notifySubmitError(error)
    } finally {
      submittingLocal.value = false
    }
  })
}

// ===== 重置表单 =====
const resetForm = () => {
  formRef.value?.resetFields()
  Object.assign(formData, {
    damaged_asset_code: '',
    asset_name_display: '',
    damaged_asset_contract_code: '',
    contract_name_display: '',
    damaged_asset_storage_code: '',
    storage_name_display: '',
    damaged_asset_number: 1,
    damaged_date: '',
    damaged_asset_description: '',
  })
  // 【AGENTS规范】重置时不需要设置approval_status 咀approver
  ElMessage.info('表单已重置')
}

// ===== 返回 =====
const goBack = () => {
  router.go(-1)
}

// ===== 生命周期 =====
onMounted(async () => {
  if (isEditMode.value) {
    const code = route.query.code as string
    if (!code) {
      ElMessage.error('编辑请求缺少资产编码')
      router.back()
      return
    }
    await loadEditData(code)
  }
})
</script>

<style lang="scss" scoped>
@use '@/assets/styles/common-forms.scss' as *;

.damaged-asset-form {
  @include form-container;

  .search-component {
    margin-bottom: 20px;
  }
}
</style>

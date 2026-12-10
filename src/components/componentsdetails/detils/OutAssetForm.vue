<!--
  OutAssetForm.vue
  出库资产表单页面（新门编辑）
  模式判断：route.query.code 存在且为编辑模式，否则为新增模式
  功能：
    - 新增出库资产记录
    - 编辑已有出库资产记录
    - 自动完成资产名称、申请人姓名、保管人姓名（使用公共建议获取器）
    - 表单验证（含借用类型归还日期联动、姓名工号一致性校验）
-->
<template>
  <div class="outasset-form" v-loading="isLoading" element-loading-text="加载中...">
    <el-card class="box-card">
      <template #header>
        <div class="card-header">
          <el-icon><Plus /></el-icon>
          <span>{{ isEditMode ? '出库资产编辑' : '出库资产录入' }}</span>
        </div>
      </template>

      <!-- 资产搜索组件（仅新增模式显示，方便快速选择资产） -->
      <ExportableAssetsSearch v-if="!isEditMode" @select="handleAssetSelect" />

      <el-form
        ref="formRef"
        :model="outAssetCreateExtendedForm"
        :rules="rules"
        label-width="140px"
        size="default"
        class="full-width-form"
      >
        <el-row :gutter="20">
          <el-col :span="24">
            <h3 class="section-title">出库资产信息</h3>
          </el-col>

          <!-- 出库资产名称（自动完成） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="出库资产名称" prop="outasset_name">
              <el-autocomplete
                v-model="outAssetCreateExtendedForm.outasset_name"
                :fetch-suggestions="fetchAssetSuggestions"
                placeholder="请输入要出库的资产名称，如：服务器主机"
                clearable
                :disabled="isEditMode"
                @select="handleAssetNameSelect"
                @change="handleAssetNameChange"
                @blur="handleAssetNameBlur"
              >
                <template #default="{ item }">
                  <div>
                    名称：{{ item.asset_name }} / 编码：{{ item.asset_code }} / 状态：{{
                      item.asset_current_status
                    }}
                  </div>
                </template>
              </el-autocomplete>
            </el-form-item>
          </el-col>

          <!-- 出库资产编码 -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="出库资产编码" prop="outasset_code">
              <el-input
                v-model="outAssetCreateExtendedForm.outasset_code"
                placeholder="请输入资产编码，如：ASSET-HW-SVR-20250101"
                clearable
                :disabled="isEditMode"
                @change="handleAssetCodeChange"
              />
            </el-form-item>
          </el-col>

          <!-- 出库数量 -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="出库数量" prop="outasset_number">
              <el-input-number
                v-model="outAssetCreateExtendedForm.outasset_number"
                :min="1"
                :max="999999"
                placeholder="请输入出库数量，如：2"
                style="width: 100%"
                :disabled="isEditMode"
              />
            </el-form-item>
          </el-col>

          <!-- 出库类型 -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="出库类型" prop="outasset_type">
              <el-select
                v-model="outAssetCreateExtendedForm.outasset_type"
                placeholder="请选择出库类型"
                style="width: 100%"
              >
                <el-option label="领用" value="receive" />
                <el-option label="借用" value="borrow" />
                <el-option label="重新发放" value="reissue" />
              </el-select>
            </el-form-item>
          </el-col>

          <!-- 出库日期 -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="出库日期" prop="outasset_date">
              <el-date-picker
                v-model="outAssetCreateExtendedForm.outasset_date"
                type="date"
                placeholder="请选择资产出库日期"
                format="YYYY-MM-DD"
                value-format="YYYY-MM-DD"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>

          <!-- 归还日期（借用时必填） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="归还日期" prop="return_date">
              <el-date-picker
                v-model="outAssetCreateExtendedForm.return_date"
                type="date"
                placeholder="请选择借用资产的预计归还日期"
                format="YYYY-MM-DD"
                value-format="YYYY-MM-DD"
                style="width: 100%"
                clearable
              />
            </el-form-item>
          </el-col>

          <!-- [HR-02] 出库申请人（自动完成） -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="申请人" prop="outasset_applicant_name">
              <el-autocomplete
                v-model="outAssetCreateExtendedForm.outasset_applicant_name"
                :fetch-suggestions="fetchEmployeeSuggestions"
                placeholder="请输入申请人姓名，如：张三"
                clearable
                @select="applicantField.handleSelect"
                @change="applicantField.handleChange"
              >
                <template #default="{ item }">
                  <div>
                    {{ item.employee_department_name }} / {{ item.employee_name }} /
                    {{ item.employee_jobcode }}
                  </div>
                </template>
              </el-autocomplete>
            </el-form-item>
            <el-form-item label="申请人工号" prop="outasset_applicant_jobcode">
              <el-input
                v-model="outAssetCreateExtendedForm.outasset_applicant_jobcode"
                placeholder="工号将根据姓名自动填入"
                disabled
                clearable
              />
            </el-form-item>
          </el-col>

          <!-- [HR-02] 出库保管人（自动完成）-->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="保管人" prop="outasset_manager_name">
              <el-autocomplete
                v-model="outAssetCreateExtendedForm.outasset_manager_name"
                :fetch-suggestions="fetchEmployeeSuggestions"
                placeholder="请输入保管人姓名，如：李四"
                clearable
                @select="managerField.handleSelect"
                @change="managerField.handleChange"
              >
                <template #default="{ item }">
                  <div>
                    {{ item.employee_department_name }} / {{ item.employee_name }} /
                    {{ item.employee_jobcode }}
                  </div>
                </template>
              </el-autocomplete>
            </el-form-item>
            <el-form-item label="保管人工号" prop="outasset_manager_jobcode">
              <el-input
                v-model="outAssetCreateExtendedForm.outasset_manager_jobcode"
                placeholder="工号将根据姓名自动填入"
                disabled
                clearable
              />
            </el-form-item>
          </el-col>

          <!-- [HR-02] 使用地点 -->
          <el-col :xs="24" :sm="24" :md="12">
            <el-form-item label="使用地点" prop="outasset_using_location">
              <el-input
                v-model="outAssetCreateExtendedForm.outasset_using_location"
                placeholder="请输入使用地点"
                clearable
              />
            </el-form-item>
          </el-col>

          <!-- 备注 -->
          <el-col :span="24">
            <el-form-item label="备注" prop="outasset_description">
              <el-input
                type="textarea"
                :rows="3"
                v-model="outAssetCreateExtendedForm.outasset_description"
                placeholder="请输入出库备注（可选）"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>

        <!-- 操作按钮 -->
        <div class="form-actions">
          <el-button v-if="!isEditMode" @click="resetForm">重置</el-button>
          <el-button type="primary" @click="submitForm" :loading="outAssetStore.loading">
            {{ isEditMode ? '保存修改' : '提交出库' }}
          </el-button>
          <el-button type="info" @click="goBack">返回</el-button>
        </div>
      </el-form>
    </el-card>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'OutAssetForm' })

import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import { notifyCallerError } from '@/utils/errorHandler'
import { useAssetStore } from '@/stores/assetStore'
// [HR-01] 后端 v1.1.0 改为 read_only，移除UserStore（用户搜索联动已移除了
import { useOutAssetStore } from '@/stores/outAssetStore'
import type {
  OutAssetCreateForm,
  OutAssetCreateExtended,
  AssetAutocompleteItem,
} from '@/types/outasset'
import type { AssetDetail, AssetUpdateForm } from '@/types/asset'
import type { EmployeeAutocompleteItem } from '@/types/outasset'
// [HR-01] 后端 v1.1.0 改为 read_only，移除EmployeeExtended（用户搜索联动已移除了
// [HR-01] 后端 v1.1.0 改为 read_only，移除useEmployeeLinkage（用户搜索联动已移除了
import { formatDate, todayLocalISO } from '@/utils/Format'
import ExportableAssetsSearch from '@/components/componentsdetails/detils/detilschildcomponents/ExportableAssetsSearch.vue'
import { createSuggestionFetcher } from '@/composables/useSuggestionFetcher'
import { useOutAssetAssetSelection } from '@/composables/useOutAssetAssetSelection'
import { createOutAssetRules } from './outAssetFormRules'
import { createOutAssetEditLoader } from './outAssetFormEditLoader'
import { useEmployeeSuggestionFetcher } from '@/composables/useEmployeeSuggestionFetcher'
import { useAutocompleteField } from '@/composables/useAutocompleteField'
import { AssetCurrentStatus } from '@/types/asset'
import { logError } from '@/utils/logger'

// ========== 类型增强：解决assetStore 类型定义缺失（运行时方法存在）==========
// 注意：createEntityStore 实际返回了getByName/getById/update 等方法，但TypeScript 未能正确推断
// 此处使用类型断言，符合“类型严格”原则（不引入any，而是明确扩展类型）。
type ExtendedAssetStore = ReturnType<typeof useAssetStore> & {
  getByName: (name: string) => Promise<AssetDetail[]>
  getById: (code: string) => Promise<AssetDetail | null>
  update: (data: AssetUpdateForm) => Promise<AssetDetail>
}
const assetStore = useAssetStore() as ExtendedAssetStore

// ========== 路由与状态==========
const route = useRoute()
const router = useRouter()
const outAssetStore = useOutAssetStore()
const formRef = ref()
const isLoading = ref(false)

// 编辑模式判断
// [P4/C-5] computed 替代 ref(!!route.query.code)：宿主 OutAssetDetails 的无 key <router-view>
// 在同路由 query 变化（?code=A → 无 code）时复用实例，setup 单次求值致模式与数据陈旧。
// 参照同仓 AssetForm.vue:118 的 computed 写法；数据加载侧由 watch(route.query.code) 承接（见下）。
const isEditMode = computed(() => !!route.query.code)

// ========== 表单数据（扩展类型，包含关联名称字段）==========
// [HR-02] 恢复 outasset_applicant_jobcode / outasset_manager_jobcode / outasset_using_location
//   以及 outasset_applicant_name / outasset_manager_name 用于前端展示
const outAssetCreateExtendedForm = reactive<OutAssetCreateExtended>({
  outasset_code: '',
  asset_recordcode: '',
  outasset_number: 1,
  outasset_applicant_jobcode: '',
  outasset_manager_jobcode: '',
  outasset_date: '',
  return_date: '',
  outasset_type: '',
  outasset_using_location: '',
  outasset_description: '',
  outasset_name: '',
  outasset_applicant_name: '',
  outasset_manager_name: '',
})

// 原始数据（用于编辑模式检测变化）
const originalFormData = ref<OutAssetCreateExtended | null>(null)
const submittingLocal = ref(false)

// 计算属性：转换为后端需要的 OutAssetCreateForm
// [HR-02] 恢复传递 outasset_applicant_jobcode / outasset_manager_jobcode / outasset_using_location
const outAssetForm = computed<OutAssetCreateForm>(() => ({
  outasset_code: outAssetCreateExtendedForm.outasset_code,
  asset_recordcode: outAssetCreateExtendedForm.asset_recordcode || undefined,
  outasset_number: outAssetCreateExtendedForm.outasset_number,
  outasset_applicant: outAssetCreateExtendedForm.outasset_applicant_jobcode || null,
  outasset_manager: outAssetCreateExtendedForm.outasset_manager_jobcode || null,
  outasset_date: outAssetCreateExtendedForm.outasset_date
    ? formatDate(outAssetCreateExtendedForm.outasset_date) || todayLocalISO()
    : todayLocalISO(),
  return_date: outAssetCreateExtendedForm.return_date
    ? formatDate(outAssetCreateExtendedForm.return_date)
    : null,
  outasset_type: outAssetCreateExtendedForm.outasset_type,
  outasset_using_location: outAssetCreateExtendedForm.outasset_using_location || null,
  outasset_description: outAssetCreateExtendedForm.outasset_description || null,
}))

// ========== 表单验证规则（工厂函数创建，validator 引用 reactive 表单）==========
const rules = createOutAssetRules(outAssetCreateExtendedForm)

// ========== 建议获取器（使用公共函数）=========
// [HR-01] 后端 v1.1.0 改为 read_only，移除 UserSuggestion 接口（用户搜索联动已移除了
/**
 * 资产名称建议获取器
 * - 使用 assetStore.getByName 获取数据
 * - - 过滤在库和待发放资产（均可出库 asset_current_status === AssetCurrentStatus.in_store || AssetCurrentStatus.pending)
 * - 转换后返回 AssetAutocompleteItem 格式
 */
const fetchAssetSuggestions = createSuggestionFetcher({
  fetchData: (query: string) => assetStore.getByName(query),
  // 允许在库和待发放资产出库（与后端 OutAssetService 校验对齐）
  filter: (asset: AssetDetail) =>
    asset.asset_current_status === AssetCurrentStatus.IN_STORE ||
    asset.asset_current_status === AssetCurrentStatus.RECYCLED_PENDING,
  transform: (asset: AssetDetail): AssetAutocompleteItem => ({
    value: asset.asset_name,
    recordcode: asset.recordcode,
    asset_name: asset.asset_name,
    asset_code: asset.asset_code,
    asset_current_status: asset.asset_current_status ?? '',
  }),
})

// [HR-02] 员工建议获取器（用于申请人保管人自动完成）
const fetchEmployeeSuggestions = useEmployeeSuggestionFetcher()

// ========== 员工选择相关逻辑（使用 useAutocompleteField） ==========
const applicantField = useAutocompleteField({
  form: outAssetCreateExtendedForm,
  nameField: 'outasset_applicant_name',
  codeField: 'outasset_applicant_jobcode',
  itemKey: 'employee_name',
  codeKey: 'employee_jobcode',
})

const managerField = useAutocompleteField({
  form: outAssetCreateExtendedForm,
  nameField: 'outasset_manager_name',
  codeField: 'outasset_manager_jobcode',
  itemKey: 'employee_name',
  codeKey: 'employee_jobcode',
})

// ========== 资产选择相关逻辑（组合式函数，DR-5 物理提取）==========
const {
  selectedAsset,
  handleAssetNameSelect,
  handleAssetNameChange,
  handleAssetNameBlur,
  handleAssetCodeChange,
  handleAssetSelect,
} = useOutAssetAssetSelection(outAssetCreateExtendedForm, assetStore)

// ========== 申请人相关逻辑 ==========
const selectedApplicant = ref<EmployeeAutocompleteItem | null>(null)

// ========== 保管人相关逻辑 ==========
const selectedManager = ref<EmployeeAutocompleteItem | null>(null)

// ========== 加载编辑数据（编辑加载器，DR-5 物理提取）==========
const loadEditData = createOutAssetEditLoader({
  form: outAssetCreateExtendedForm,
  selectedApplicant,
  selectedManager,
  originalFormData,
  isLoading,
  store: outAssetStore,
  router,
})

// ========== 提交表单 ==========
/** 编辑模式下表单是否有实际修改 */
const hasFormChanged = (): boolean => {
  if (!isEditMode.value || !originalFormData.value) return false
  return Object.keys(outAssetCreateExtendedForm).some(
    (key) =>
      (outAssetCreateExtendedForm as Record<string, unknown>)[key] !==
      (originalFormData.value as Record<string, unknown>)[key],
  )
}

/** 提交成功后的跳转与刷新 */
const finalizeSubmitSuccess = () => {
  outAssetStore.setRefreshFlag(true)
  router.push({ name: 'OutAssetDetails' })
}

/** 提交失败的统一错误处理（[B-34] 收编单出口：AxiosError 已由拦截器提示） */
const handleFormSubmitError = (error: unknown) => {
  logError('components/componentsdetails/detils/OutAssetForm', '出库资产提交失败:', error)
  notifyCallerError(
    error,
    error instanceof Error ? `操作失败：${error.message}` : '操作失败，请检查网络连接后重试',
  )
}

/** 按新增/编辑分支执行提交 */
const performSubmit = async () => {
  if (isEditMode.value) {
    const recordcode = route.query.code as string
    await outAssetStore.update({ recordcode, ...outAssetForm.value })
    ElMessage.success('出库资产修改成功')
  } else {
    await outAssetStore.create(outAssetForm.value)
    ElMessage.success('出库资产录入成功')
    // 后台自动更新状态，不需要前端更新
    // 出库成功后，更新对应资产的状态为“在用”（in_use）
    // if (outAssetCreateExtendedForm.outasset_code) {
    //   await assetStore.update({
    //     asset_code: outAssetCreateExtendedForm.outasset_code,
    //     asset_current_status: 'in_use',
    //   })
    // }
  }
}

const submitForm = () => {
  formRef.value.validate(async (valid: boolean) => {
    if (!valid) {
      ElMessage.error('请填写所有必填项（标记为 * 的字段）')
      return
    }

    // 编辑模式下检查是否有修改
    if (isEditMode.value && originalFormData.value && !hasFormChanged()) {
      ElMessage.info('数据未修改，无需提交')
      return
    }

    // 双击守卫：置位紧贴 try，避免提前 return 跳过 finally 锁死表单
    if (submittingLocal.value) return
    submittingLocal.value = true
    try {
      await performSubmit()
      finalizeSubmitSuccess()
    } catch (error: unknown) {
      handleFormSubmitError(error)
    } finally {
      submittingLocal.value = false
    }
  })
}

// ========== 重置表单（仅新增模式） ==========
const resetForm = () => {
  formRef.value?.resetFields()
  Object.assign(outAssetCreateExtendedForm, {
    outasset_code: '',
    asset_recordcode: '',
    outasset_number: 1,
    outasset_applicant_jobcode: '',
    outasset_manager_jobcode: '',
    outasset_date: '',
    return_date: '',
    outasset_type: '',
    outasset_using_location: '',
    outasset_description: '',
    outasset_name: '',
    outasset_applicant_name: '',
    outasset_manager_name: '',
  })
  selectedAsset.value = null
  selectedApplicant.value = null
  selectedManager.value = null
  ElMessage.info('表单已重置')
}

// ========== 返回 ==========
const goBack = () => {
  router.go(-1)
}

// ========== 生命周期 ==========
// [P4/C-5] onMounted 单次加载改 watch(route.query.code) immediate：宿主无 key <router-view>
// 在同路由 query 变化（?code=A → 无 code / A → B）时复用实例，原 onMounted 不重跑 →
// 模式（isEditMode 已改 computed）与数据陈旧。code 变化即重载编辑数据；切回新增模式
// 时重置表单 + 清校验残留（防 A 的数据滞留）。预填 asset 仅首帧消费一次（immediate）。
watch(
  () => route.query.code,
  async (code, prevCode) => {
    if (code) {
      await loadEditData(code as string)
      return
    }
    // 无 code（新增模式）：若从编辑态切换而来，重置表单避免残留
    if (prevCode !== undefined) {
      formRef.value?.clearValidate()
      Object.assign(outAssetCreateExtendedForm, {
        outasset_code: '',
        asset_recordcode: '',
        outasset_number: 1,
        outasset_applicant_jobcode: '',
        outasset_manager_jobcode: '',
        outasset_date: '',
        return_date: '',
        outasset_type: '',
        outasset_using_location: '',
        outasset_description: '',
        outasset_name: '',
        outasset_applicant_name: '',
        outasset_manager_name: '',
      })
      selectedAsset.value = null
      selectedApplicant.value = null
      selectedManager.value = null
      originalFormData.value = null
    }
  },
  { immediate: true },
)

// 新增模式预填：详情页出库入口传 asset（资产 recordcode），勿用 code（编辑模式占用）。
// 仅首帧消费一次（与编辑加载互斥：有 code 走编辑，无 code 才预填），故保留 onMounted。
onMounted(async () => {
  if (isEditMode.value) return
  const presetAsset = route.query.asset as string
  if (!presetAsset) return
  try {
    const asset = await assetStore.getById(presetAsset)
    if (asset) {
      handleAssetSelect(asset)
    } else {
      ElMessage.warning(`未找到资产记录 ${presetAsset}，请手动选择`)
    }
  } catch (error) {
    logError('components/componentsdetails/detils/OutAssetForm', '预填资产加载失败:', error)
    ElMessage.warning('预填资产加载失败，请手动选择')
  }
})
</script>

<style lang="scss" scoped src="./OutAssetForm.scss"></style>

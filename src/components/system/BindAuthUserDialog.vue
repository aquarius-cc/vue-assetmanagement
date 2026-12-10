<!--
@file 绑定认证用户弹窗，支持查看绑定状态、绑定、解绑和替换绑定用户（双模式）
@component BindAuthUserDialog.vue
@usedBy
  - components/componentsdetails/UserDetails.vue: 员工管理页「绑定账号」（mode=from-employee）
  - views/system/AuthUserManage.vue: 认证用户管理页绑定弹窗（mode=from-authuser）
@dependsOn
  - stores/authUserStore: useAuthUserStore 认证用户绑定/解绑/替换/列表接口
  - utils/pagination: DEFAULT_SUGGESTION_LIMIT 联想条数上限（MA-21）
-->
<template>
  <el-dialog
    :model-value="visible"
    :title="dialogTitle"
    width="640px"
    destroy-on-close
    @update:model-value="$emit('update:visible', $event)"
  >
    <!-- [P4/E-6] v-loading 移入仅加载态渲染的占位 div（同 UserRoleAssignDialog：消非加载态留白） -->
    <div v-if="loading" v-loading="true" class="loading-area" style="min-height: 120px" />
    <template v-if="!loading">
      <template v-if="boundEmployee">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="工号">{{
            boundEmployee.employee_jobcode
          }}</el-descriptions-item>
          <el-descriptions-item label="姓名">{{
            boundEmployee.employee_name
          }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <StatusTag :status="boundEmployee.employee_status" map-type="employee" />
          </el-descriptions-item>
          <el-descriptions-item label="绑定用户">{{
            props.authUser?.username || '无'
          }}</el-descriptions-item>
        </el-descriptions>
        <div class="action-row">
          <el-button
            type="danger"
            plain
            :loading="actionLoading"
            :disabled="!boundEmployee?.employee_jobcode"
            @click="handleUnbind"
            >解绑</el-button
          >
          <el-button type="warning" plain :loading="actionLoading" @click="showSearch = true"
            >替换</el-button
          >
        </div>
      </template>
      <template v-else>
        <div class="search-section">
          <!-- [S3] placeholder 按 mode 分流：from-employee 搜认证账号而非员工 -->
          <el-input
            v-model="searchKeyword"
            :placeholder="mode === 'from-employee' ? '搜索认证用户名或邮箱' : '搜索员工姓名或工号'"
            clearable
          />
          <!-- [S3] BindCandidate 统一候选渲染（DR-2 单列表模板）；StatusTag 仅 status 存在时渲染 -->
          <div v-if="candidates.length" class="search-results">
            <div
              v-for="cand in candidates"
              :key="cand.key"
              class="search-item"
              @click="handleSelectCandidate(cand)"
            >
              <span class="emp-name">{{ cand.label }}</span>
              <span class="emp-jobcode">{{ cand.sub }}</span>
              <StatusTag
                v-if="cand.status"
                :status="cand.status"
                map-type="employee"
                size="small"
              />
            </div>
          </div>
          <div v-else-if="searchKeyword && !searching && !selectedCandidate" class="empty-tip">
            无匹配结果
          </div>
        </div>
      </template>
    </template>
    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <!-- [S3] 双模式统一单按钮：!boundEmployee 时两种 mode 均有绑定入口（修复：
           旧版仅 from-authuser 渲染提交按钮，from-employee 无任何入口）；showSearch 走替换 -->
      <el-button
        v-if="!boundEmployee || showSearch"
        type="primary"
        :disabled="!selectedCandidate"
        :loading="actionLoading"
        @click="showSearch ? handleReplace() : handleBind()"
      >
        {{ showSearch ? '确认替换' : '绑定' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthUserStore } from '@/stores/authUserStore'
import { useDebouncedSearch } from '@/composables/useDebouncedSearch'
import { DEFAULT_SUGGESTION_LIMIT } from '@/utils/pagination'
import type { AuthUser, BoundEmployee } from '@/types/authuser'
import type { Employee } from '@/types/user'
import StatusTag from '@/components/commoncomponents/StatusTag.vue'

interface Props {
  visible: boolean
  mode: 'from-authuser' | 'from-employee'
  authUser?: { id: number; username: string } | null
  employeeJobcode?: string
  employeeName?: string
}

const props = withDefaults(defineProps<Props>(), {
  authUser: null,
  employeeJobcode: '',
  employeeName: '',
})

const emit = defineEmits<{
  'update:visible': [value: boolean]
  saved: []
}>()

const authUserStore = useAuthUserStore()

/** [S3] 统一候选模型（DR-2：单列表模板服务双模式）：
 * value=提交值（from-authuser=employee_jobcode；from-employee=auth_username）；
 * status 仅 from-authuser 有值（员工状态），from-employee 为 undefined 不渲染 StatusTag */
interface BindCandidate {
  key: string
  label: string
  sub: string
  display: string
  value: string
  status?: string
}

const loading = ref(false)
const actionLoading = ref(false)
const boundEmployee = ref<BoundEmployee | null>(null)
const searchKeyword = ref('')
const candidates = ref<BindCandidate[]>([])
const searching = ref(false)
const selectedCandidate = ref<BindCandidate | null>(null)
const showSearch = ref(false)

const dialogTitle = ref('绑定用户')

// [BF-095/M-8] 程序化回填关键词（选中员工后写入 "姓名 (工号)"）会触发防抖检索，
// 该检索必然无命中并把空态提示打回已选状态；置 suppress 标志跳过这一次回调。
let suppressNextSearch = false

// [S3] 候选映射：员工 → BindCandidate（「姓名 (工号)」回填格式逐字保留，BF-095 用例断言）
const mapEmployeeToCandidate = (emp: Employee): BindCandidate => ({
  key: emp.employee_jobcode,
  label: emp.employee_name,
  sub: emp.employee_jobcode,
  display: `${emp.employee_name} (${emp.employee_jobcode})`,
  value: emp.employee_jobcode,
  status: emp.employee_status,
})

// [S3] 候选映射：认证账号 → BindCandidate（from-employee 提交值 = auth_username）
const mapAuthUserToCandidate = (u: AuthUser): BindCandidate => {
  const sub = u.email || ''
  return {
    key: `auth-${u.auth_id}-${u.auth_username}`,
    label: u.auth_username,
    sub,
    display: sub ? `${u.auth_username} (${sub})` : u.auth_username,
    value: u.auth_username,
  }
}

// 使用防抖搜索 composable（[S3] 候选源按 mode 分流，见下）
useDebouncedSearch(searchKeyword, async (value) => {
  if (suppressNextSearch) {
    suppressNextSearch = false
    return
  }
  if (!value.trim()) {
    candidates.value = []
    selectedCandidate.value = null
    return
  }
  searching.value = true
  try {
    if (props.mode === 'from-employee') {
      // from-employee 候选源 = 未绑定认证账号：silent 防回写共享 store 态（M-05
      // 契约），?? [] 兜 stale 语义（BF-138#2：非 silent 与列表页共享 seq 互作废）
      const list =
        (await authUserStore.getList(
          { page: 1, page_size: DEFAULT_SUGGESTION_LIMIT, search: value.trim() },
          { silent: true },
        )) ?? []
      candidates.value = list.filter((u) => !u.bound_employee).map(mapAuthUserToCandidate)
    } else {
      const emps = await authUserStore.searchEmployees(value.trim())
      candidates.value = emps.map(mapEmployeeToCandidate)
    }
  } catch {
    candidates.value = []
  } finally {
    searching.value = false
  }
})

const loadBindStatus = async () => {
  if (props.mode === 'from-authuser' && props.authUser) {
    loading.value = true
    try {
      const result = await authUserStore.getBoundEmployee(props.authUser.id)
      // 【防御性校验】确保返回数据包含 employee_jobcode，防止 undefined 传入后续 API
      boundEmployee.value = result && result.employee_jobcode ? result : null
      dialogTitle.value = `绑定用户 — ${props.authUser.username}`
    } catch {
      boundEmployee.value = null
    } finally {
      loading.value = false
    }
  } else if (props.mode === 'from-employee' && props.employeeJobcode) {
    loading.value = true
    dialogTitle.value = `绑定用户 — ${props.employeeName || props.employeeJobcode}`
    boundEmployee.value = null
    loading.value = false
  }
}

watch(
  () => props.visible,
  (val) => {
    if (val) {
      boundEmployee.value = null
      searchKeyword.value = ''
      candidates.value = []
      selectedCandidate.value = null
      showSearch.value = false
      loadBindStatus()
    }
  },
)

const handleSelectCandidate = (cand: BindCandidate) => {
  suppressNextSearch = true
  selectedCandidate.value = cand
  searchKeyword.value = cand.display
  candidates.value = []
}

const handleBind = async () => {
  // [S3] 载荷按 mode 分流：from-employee 取 props.employeeJobcode（父组件已传入）、
  // from-authuser 取候选 employee_jobcode；去除对 props.authUser 的硬依赖
  //（from-employee 场景不传 authUser，旧版在此静默 return）
  const jobcode =
    props.mode === 'from-employee' ? props.employeeJobcode : (selectedCandidate.value?.value ?? '')
  const username =
    props.mode === 'from-employee'
      ? (selectedCandidate.value?.value ?? '')
      : (props.authUser?.username ?? '')
  if (!jobcode || !username) return
  actionLoading.value = true
  try {
    await authUserStore.bindAuthUser(jobcode, username)
    ElMessage.success('绑定成功')
    emit('update:visible', false)
    emit('saved')
  } catch (error: unknown) {
    const msg = (error as { message?: string })?.message || '绑定失败'
    ElMessage.error(msg)
  } finally {
    actionLoading.value = false
  }
}

const handleUnbind = async () => {
  if (!boundEmployee.value?.employee_jobcode) {
    ElMessage.error('未找到绑定的员工信息，请刷新后重试')
    return
  }
  try {
    await ElMessageBox.confirm(
      `确认解绑员工 ${boundEmployee.value.employee_name} 的用户绑定？`,
      '解绑确认',
      { type: 'warning' },
    )
  } catch {
    return
  }
  actionLoading.value = true
  try {
    await authUserStore.unbindAuthUser(boundEmployee.value.employee_jobcode)
    ElMessage.success('解绑成功')
    emit('update:visible', false)
    emit('saved')
  } catch (error: unknown) {
    const msg = (error as { message?: string })?.message || '解绑失败'
    ElMessage.error(msg)
  } finally {
    actionLoading.value = false
  }
}

const handleReplace = async () => {
  // [S3] 载荷取自 BindCandidate.value（from-authuser=employee_jobcode）；仍事实限定
  // from-authuser（showSearch 仅由已绑定分支的替换按钮触发）
  if (!selectedCandidate.value?.value || !props.authUser) return
  actionLoading.value = true
  try {
    await authUserStore.replaceAuthUser(selectedCandidate.value.value, props.authUser.username)
    ElMessage.success('替换成功')
    emit('update:visible', false)
    emit('saved')
  } catch (error: unknown) {
    const msg = (error as { message?: string })?.message || '替换失败'
    ElMessage.error(msg)
  } finally {
    actionLoading.value = false
  }
}
</script>

<style scoped>
.loading-area {
  min-height: 80px;
}

.action-row {
  display: flex;
  gap: 12px;
  margin-top: 16px;
}

.search-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.search-results {
  border: 1px solid var(--border-color-light);
  border-radius: 4px;
  max-height: 240px;
  overflow-y: auto;
}

.search-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  cursor: pointer;
  transition: background-color 0.15s;
}

.search-item:hover {
  background-color: var(--background-color);
}

.emp-name {
  font-weight: 500;
}

.emp-jobcode {
  color: var(--text-secondary);
  font-size: 14px;
}

.empty-tip {
  text-align: center;
  color: var(--text-secondary);
  padding: 24px 0;
}
</style>

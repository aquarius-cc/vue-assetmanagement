<!--
@file 修改当前登录用户密码弹窗
@component ChangePasswordDialog
@usedBy
  - components/AsideMenu.vue: 侧边栏改密入口
@dependsOn
  - stores/auth: changePassword（成功后静默登出）
  - api/auth: PUT /auth/profile/
-->
<template>
  <el-dialog
    :model-value="modelValue"
    title="修改密码"
    width="420px"
    append-to-body
    :close-on-click-modal="false"
    @update:model-value="emit('update:modelValue', $event)"
    @closed="onClosed"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="90px" @submit.prevent>
      <el-form-item label="原密码" prop="old_password">
        <el-input
          v-model="form.old_password"
          type="password"
          show-password
          autocomplete="current-password"
          placeholder="请输入原密码"
        />
      </el-form-item>
      <el-form-item label="新密码" prop="password">
        <el-input
          v-model="form.password"
          type="password"
          show-password
          autocomplete="new-password"
          placeholder="请输入新密码"
          @input="revalidateConfirm"
        />
      </el-form-item>
      <el-form-item label="确认密码" prop="confirmPassword">
        <el-input
          v-model="form.confirmPassword"
          type="password"
          show-password
          autocomplete="new-password"
          placeholder="请再次输入新密码"
          @keyup.enter="submit"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">确定</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { reactive, ref } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import type { ChangePasswordForm } from '@/types/authuser'

defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const authStore = useAuthStore()
const router = useRouter()
const formRef = ref<FormInstance>()
const submitting = ref(false)
const form = reactive<ChangePasswordForm>({
  old_password: '',
  password: '',
  confirmPassword: '',
})

function validateConfirm(
  _rule: unknown,
  value: string,
  callback: (error?: string | Error) => void,
): void {
  if (!value) return callback(new Error('请再次输入新密码'))
  if (value !== form.password) return callback(new Error('两次输入的密码不一致'))
  callback()
}

const rules: FormRules = {
  old_password: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  password: [{ required: true, message: '请输入新密码', trigger: 'blur' }],
  confirmPassword: [{ validator: validateConfirm, trigger: 'blur' }],
}

function revalidateConfirm(): void {
  if (form.confirmPassword) {
    void formRef.value?.validateField('confirmPassword').catch(() => {})
  }
}

function close(): void {
  emit('update:modelValue', false)
}

function onClosed(): void {
  formRef.value?.resetFields()
  formRef.value?.clearValidate()
}

async function submit(): Promise<void> {
  if (submitting.value) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  // 最终一致性兜底：防止确认字段校验结果过期
  if (form.password !== form.confirmPassword) {
    ElMessage.error('两次输入的密码不一致')
    return
  }
  submitting.value = true
  try {
    const result = await authStore.changePassword({
      old_password: form.old_password,
      password: form.password,
    })
    if (result.success) {
      ElMessage.success('密码已修改，请用新密码重新登录')
      close()
      router.replace('/login')
      return
    }
    if (!result.notified) ElMessage.error(result.message)
  } catch {
    ElMessage.error('修改密码失败，请稍后重试')
  } finally {
    submitting.value = false
  }
}
</script>

<style lang="scss" scoped>
:deep(.el-form-item:last-child) {
  margin-bottom: 0;
}
</style>

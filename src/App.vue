<!--
@file 应用根组件，挂载路由视图、初始化暗色模式，并提供首屏瞬时故障重试横幅
@component App
@usedBy
  - main.ts: 应用入口
@dependsOn
  - composables/useDarkMode: 暗色模式逻辑
  - stores/auth: authInitTransient/pendingRetryRoute（P1/A-2 拍板4·A1 横幅方案）
-->
<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { useDarkMode } from '@/composables/useDarkMode'
import { useAuthStore } from '@/stores/auth'
import './styles/variables.css'

// 初始化暗色模式
useDarkMode()

// [P1/A-2·拍板4] 首屏 F5 瞬时故障横幅：guard 取消导航（return false）时 router-view
// 为空，由本横幅提供明确错误态与重试入口（非白屏）。重试成功后 replace 回被取消的
// 目标路由（pendingRetryRoute 由 guard 瞬时分支存 to.fullPath）。
const authStore = useAuthStore()
const router = useRouter()
const { authInitTransient } = storeToRefs(authStore)

async function handleRetryInit(): Promise<void> {
  try {
    await authStore.initAuthState()
    // 成功：跳回被取消导航的目标路由。先清空再 replace——authInitialized 已由
    // initAuthState 置 true，守卫不会重复初始化；显式清 authInitTransient 覆盖
    // 「已初始化早返回」路径（该路径不经过成功分支的置位）
    const target = authStore.pendingRetryRoute ?? '/main'
    authStore.pendingRetryRoute = null
    authStore.authInitTransient = false
    await router.replace(target)
  } catch {
    // 再次瞬时失败：initAuthState 内部保持 authInitTransient=true，横幅持续展示
  }
}
</script>

<template>
  <div v-if="authInitTransient" class="auth-init-banner" role="alert">
    <span>网络连接异常，无法验证登录状态</span>
    <el-button size="small" type="primary" @click="handleRetryInit">重试</el-button>
  </div>
  <router-view></router-view>
</template>

<style scoped>
.auth-init-banner {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 10px 16px;
  background: var(--el-color-warning-light-9, #fef6f0);
  color: var(--el-color-warning, #e6a23c);
  font-size: 14px;
  border-bottom: 1px solid var(--el-color-warning-light-7, #f8c997);
}
</style>

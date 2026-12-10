<!--
@file 应用侧边导航栏，提供菜单导航和权限控制
@component AsideMenu
@usedBy
  - views/MainView.vue: 主布局页面侧边栏
@dependsOn
  - stores/appStore: 侧边栏折叠状态
  - composables/usePermission: 菜单权限控制
  - components/DarkModeToggle: 暗色模式切换
  - components/NotificationBell: 通知铃铛
-->
<template>
  <div class="container">
    <el-row class="tac">
      <el-col :span="24">
        <!--
          【R4-04 兜底入口】资产快速扫码/输入直达（扫码枪/手动粘贴），置于菜单顶部
        -->
        <AssetQuickScan />
        <!--
          侧边栏折叠功能：
          - collapse 属性绑定 appStore.sidebarCollapsed 状态
          - 折叠时仅显示图标，展开时显示图标+文字
          - 折叠/展开状态持久化到 localStorage（由 appStore.toggleSidebar 管理）
        -->
        <el-menu
          :default-active="currentRoute"
          class="el-menu-vertical"
          :collapse="appStore.sidebarCollapsed"
          @select="handleSelect"
          :unique-opened="false"
        >
          <el-menu-item index="/main">
            <el-icon><Location /></el-icon>
            <span>首页</span>
          </el-menu-item>

          <el-sub-menu index="asset">
            <template #title>
              <el-icon><Grid /></el-icon>
              <span>资产管理</span>
            </template>
            <el-menu-item index="/main/assetdetails">资产详情</el-menu-item>
            <el-menu-item index="/main/assetdetails/grouped">资产分组展开</el-menu-item>
            <el-menu-item index="/main/assetform" v-if="canOperateAsset">资产录入</el-menu-item>
            <el-menu-item index="/main/outassetdetails">资产出库</el-menu-item>
            <el-menu-item index="/main/recycleassetdetails">资产回收</el-menu-item>
            <el-menu-item index="/main/brokenassetdetails">损坏资产</el-menu-item>
            <el-menu-item index="/main/lostassetdetails">遗失资产</el-menu-item>
            <el-menu-item index="/main/foundassetdetails">找回资产</el-menu-item>
            <el-menu-item index="/main/repairassetdetails">维修记录</el-menu-item>
            <el-menu-item index="/main/damagedassetdetails" v-if="canApproveDamaged"
              >资产待报废</el-menu-item
            >
            <el-menu-item index="/main/wasteassetdetails">已报废资产</el-menu-item>
            <el-menu-item index="/main/unregisteredassetdetails" v-if="canHandleUnregistered"
              >未登记资产</el-menu-item
            >
            <el-menu-item index="/main/harddisksndetails">硬盘序列号</el-menu-item>
            <el-menu-item index="/main/assettypedetails" v-if="canManageSystem"
              >资产分类</el-menu-item
            >
          </el-sub-menu>

          <el-menu-item index="/main/contractdetails" v-if="canManageSystem">
            <el-icon><Notebook /></el-icon>
            <span>合同管理</span>
          </el-menu-item>

          <el-menu-item index="/main/storagedetails" v-if="canManageSystem">
            <el-icon><HomeFilled /></el-icon>
            <span>仓库管理</span>
          </el-menu-item>

          <!-- 通讯录管理：顶级入口（与员工信息平级），与路由 meta.title 一致 -->
          <el-menu-item index="/main/departmentmanagement" v-if="canManageSystem">
            <el-icon><Postcard /></el-icon>
            <span>通讯录管理</span>
          </el-menu-item>

          <el-sub-menu index="employee" v-if="canManageSystem">
            <template #title>
              <el-icon><UserFilled /></el-icon>
              <span>员工信息</span>
            </template>
            <el-menu-item index="/main/userdetails">员工管理</el-menu-item>
            <el-menu-item index="/main/departmentdetails">部门管理</el-menu-item>
            <el-menu-item index="/main/roledetails">角色管理</el-menu-item>
            <el-menu-item index="/main/authusermanage">账号管理</el-menu-item>
          </el-sub-menu>

          <!-- 操作日志：与合同管理、仓库管理、员工信息同级 -->
          <el-menu-item index="/main/operationlogdetails">
            <el-icon><Document /></el-icon>
            <span>资产类操作日志</span>
          </el-menu-item>
          <el-menu-item index="/main/auditlogdetails" v-if="canViewAuditLog">
            <el-icon><Document /></el-icon>
            <span>其它操作日志</span>
          </el-menu-item>

          <el-menu-item index="/main/notifications">
            <el-icon><Bell /></el-icon>
            <span>通知中心</span>
          </el-menu-item>

          <!-- 暗色模式切换按钮 -->
          <DarkModeToggle class="dark-mode-toggle" :compact="appStore.sidebarCollapsed" />

          <!-- P1-8 通知铃铛 -->
          <NotificationBell class="notification-bell" />

          <!-- 修改密码入口（折叠态仅图标） -->
          <div
            class="password-entry"
            @click="changePasswordVisible = true"
            @keydown.enter.prevent="changePasswordVisible = true"
            @keydown.space.prevent="changePasswordVisible = true"
            role="button"
            tabindex="0"
            aria-label="修改密码"
            title="修改密码"
          >
            <el-icon><Lock /></el-icon>
            <span v-if="!appStore.sidebarCollapsed" class="entry-text">修改密码</span>
          </div>

          <!-- 折叠/展开按钮 -->
          <div
            class="collapse-toggle"
            @click="appStore.toggleSidebar"
            @keydown.enter.prevent="appStore.toggleSidebar"
            @keydown.space.prevent="appStore.toggleSidebar"
            role="button"
            tabindex="0"
            :aria-label="appStore.sidebarCollapsed ? '展开菜单' : '收起菜单'"
          >
            <el-icon>
              <ArrowLeft v-if="!appStore.sidebarCollapsed" />
              <ArrowRight v-else />
            </el-icon>
            <span v-if="!appStore.sidebarCollapsed" class="collapse-text">收起菜单</span>
          </div>
        </el-menu>
      </el-col>
    </el-row>
    <ChangePasswordDialog v-model="changePasswordVisible" />
  </div>
</template>
<script lang="ts" setup>
import {
  Grid,
  HomeFilled,
  Location,
  Notebook,
  Postcard,
  UserFilled,
  ArrowLeft,
  ArrowRight,
  Document,
  Bell,
  Lock,
} from '@element-plus/icons-vue'
import { useRouter, useRoute, onBeforeRouteUpdate } from 'vue-router'
import { ref } from 'vue'
import { useAppStore } from '@/stores/app'
import { usePermission } from '@/composables/usePermission'
import DarkModeToggle from '@/components/DarkModeToggle.vue'
import NotificationBell from '@/components/commoncomponents/NotificationBell.vue'
import AssetQuickScan from '@/components/commoncomponents/AssetQuickScan.vue'
import ChangePasswordDialog from '@/components/commoncomponents/ChangePasswordDialog.vue'
import { logError } from '@/utils/logger'

const router = useRouter()
const route = useRoute()
const appStore = useAppStore()
const changePasswordVisible = ref(false)
// [R-3/M-RC-07] 菜单可见性须与路由守卫同口径（纯角色层级 ≥ asset_admin）：
// 不用细粒度权限码（如 asset:create 的 hasPermission 判定）——其对非 admin
// 读 authStore.permissions，权限点表未种子化时会误隐藏菜单，与
// meta.requiredMinRole 的层级判定不一致
// [M-RC-17] 五判据全部复用 usePermission 层级口径实现（DR-4 单一来源）：
// 菜单（本组件）+ 路由守卫（guards.ts roleWhitelist）+ 后端 permission_classes
// （IsAuthenticated / IsAssetAdminOrAbove 层级）三方同口径，权限码双轨归零；
// 权限码为种子态展示位，不作为菜单事实来源（RolePermDialog 手工授权他角色
// 后菜单仍以层级为准——与守卫行为一致，见 merge-audit §3.1.8）
const {
  canOperateAsset,
  canManageSystem,
  canApproveDamaged,
  canHandleUnregistered,
  canViewAuditLog,
} = usePermission()

const currentRoute = ref(route.path)

onBeforeRouteUpdate((to) => {
  currentRoute.value = to.path
})

const handleSelect = (path: string) => {
  router.push(path).catch((err) => {
    if (!err.message.includes('NavigationDuplicated')) {
      logError('components/AsideMenu', '菜单跳转失败:', err)
    }
  })
}
</script>
<style lang="scss" scoped>
@use '@/assets/styles/global-scroll.scss' as *;

.container {
  width: 100%;
  height: 100%;
  padding: 0;
  margin: 0;
  box-sizing: border-box;
  border-right: 1px solid var(--border-color);
  background: var(--gradient-background);
  overflow-y: auto;
  overflow-x: hidden;

  .tac {
    outline: none;
  }
}

:deep(.el-menu) {
  border-right: none;
  background: transparent;
}

.container :deep(.el-menu-item) {
  height: 50px;
  line-height: 50px;
  color: var(--text-primary);
  transition: all 0.3s ease;
  border-radius: 8px;
  margin: 4px 8px;

  &:hover {
    background-color: var(--opacity-primary-light);
    color: var(--color-primary);
  }

  .el-icon {
    margin-right: 8px;
    font-size: 16px;
  }
}

.container :deep(.el-menu-item.is-active) {
  background-color: var(--opacity-primary-lighter);
  color: var(--color-primary);
  font-weight: 600;
  border-right: 3px solid var(--color-primary);
  border-radius: 0 8px 8px 0;
  margin-right: 0;
}

.container :deep(.el-sub-menu .el-menu-item.is-active) {
  background-color: var(--opacity-primary-light);
  color: var(--color-primary);
  font-weight: 500;
  border-radius: 0 8px 8px 0;
}

:deep(.el-menu-item .el-icon + span) {
  white-space: nowrap;
  font-size: 14px;
}

.container :deep(.el-sub-menu__title) {
  height: 50px;
  line-height: 50px;
  color: var(--text-primary);
  border-radius: 8px;
  margin: 4px 8px;

  &:hover {
    background-color: var(--background-color);
  }
}

// 暗色模式切换按钮样式
.dark-mode-toggle {
  margin: 8px;
  border-radius: 8px;
  transition: all 0.3s ease;

  &:hover {
    transform: translateY(-1px);
  }
}

// 修改密码入口样式（与折叠按钮同区、同交互）
.password-entry {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  margin: 8px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-secondary);
  transition: all 0.3s ease;

  &:hover {
    background-color: var(--opacity-primary-light);
    color: var(--color-primary);
  }

  .el-icon {
    font-size: 16px;
  }

  .entry-text {
    font-size: 14px;
    white-space: nowrap;
  }
}

// 折叠/展开按钮样式
.collapse-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  margin: 8px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-secondary);
  transition: all 0.3s ease;
  border-top: 1px solid var(--border-color);

  &:hover {
    background-color: var(--opacity-primary-light);
    color: var(--color-primary);
  }

  .el-icon {
    font-size: 16px;
  }

  .collapse-text {
    font-size: 14px;
    white-space: nowrap;
  }
}
</style>

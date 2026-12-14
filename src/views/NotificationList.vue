<!--
@file 通知列表页面，支持按类型、优先级、已读状态筛选与分页
@component NotificationList
@usedBy
  - router/index.ts: 路由懒加载
@dependsOn
  - stores/notificationStore: 通知数据状态
  - utils/navigation: 安全跳转工具
  - utils/Format: 日期时间格式化
-->
<script setup lang="ts">
/**
 * 通知列表页面
 * 支持按类型、优先级、已读状态筛选，关键词搜索，分页
 */
import { reactive, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { isApiError as isAxiosError } from '@/utils/errorHandler'
import { useNotificationStore } from '@/stores'
import { safeNavigate } from '@/utils/navigation'
import { formatDateTimeFull } from '@/utils/Format'
import { usePagedList } from '@/composables/usePagedList'
import CommonPagination from '@/components/commoncomponents/CommonPagination.vue'
import { NOTIFICATION_PRIORITY_COLOR_MAP, NOTIFICATION_TYPE_COLOR_MAP } from '@/utils/statusMapping'
import type { NotificationItem, NotificationFilterParams } from '@/types/notification'

// 筛选参数
const filters = reactive({
  notification_type: '',
  priority: '',
  is_read: '' as string,
  keyword: '',
})

const notificationStore = useNotificationStore()

// [S10/M-14] usePagedList 薄适配层：[S12/B-32] store.fetchNotifications 返回写回载荷
// 或 null（过期/被抢占，ADR-002）；null → skipWrite 不写回（usePagedList.ts:87-89），
// 保留现有表格数据。浅拷贝 [...payload.results] 取快照隔离 store 数组（推送/覆盖不
// 污染已渲染页；ADR-002 边界①②③）。列表/分页/请求序号守卫由 usePagedList 统一承载。
const {
  list: notifications,
  loading,
  total,
  currentPage,
  pageSize,
  search,
  changePage,
  refresh,
} = usePagedList<NotificationItem>({
  tag: 'NotificationList',
  errorMessage: '加载通知列表失败',
  fixedParams: {},
  fetcher: async (params) => {
    const payload = await notificationStore.fetchNotifications(params as NotificationFilterParams)
    if (!payload) return { results: [], count: 0, skipWrite: true }
    return { results: [...payload.results], count: payload.count }
  },
})

/** 筛选参数合并（含 is_read 字符串→布尔归一） */
function buildFilterParams(): Record<string, unknown> {
  const p: Record<string, unknown> = {}
  if (filters.is_read) p.is_read = filters.is_read === 'true'
  if (filters.notification_type) p.notification_type = filters.notification_type
  if (filters.priority) p.priority = filters.priority
  if (filters.keyword) p.keyword = filters.keyword
  return p
}

// 选项
const typeOptions = [
  { label: '全部', value: '' },
  { label: '审批', value: 'approval' },
  { label: '状态变更', value: 'status_change' },
  { label: '系统', value: 'system' },
]
const priorityOptions = [
  { label: '全部', value: '' },
  { label: '高', value: 'high' },
  { label: '中', value: 'medium' },
  { label: '低', value: 'low' },
]
const readOptions = [
  { label: '全部', value: '' },
  { label: '未读', value: 'false' },
  { label: '已读', value: 'true' },
]

// [批次4b C-16] 优先级/类型颜色收编 statusMapping 单源（裁决：本页口径为权威），
// 模板直用 NOTIFICATION_*_MAP 常量，无本地别名。

function handleSearch() {
  search(buildFilterParams())
}

function handleReset() {
  filters.notification_type = ''
  filters.priority = ''
  filters.is_read = ''
  filters.keyword = ''
  search(buildFilterParams())
}

function handleSizeChange(size: number) {
  pageSize.value = size
  search(buildFilterParams())
}

async function handleMarkRead(row: NotificationItem) {
  if (!row.is_read) {
    try {
      await notificationStore.markRead(row.id)
    } catch (err) {
      if (!isAxiosError(err)) {
        ElMessage.warning((err as Error).message || '标记已读失败')
      }
    }
  }
  if (row.related_url) {
    safeNavigate(row.related_url)
  }
}

async function handleMarkAllRead() {
  try {
    await notificationStore.markAllRead()
    refresh()
  } catch (err) {
    if (!isAxiosError(err)) {
      ElMessage.warning((err as Error).message || '操作失败')
    }
  }
}

onMounted(() => {
  search()
})
</script>

<template>
  <div class="notification-list">
    <div class="page-header">
      <h2>通知中心</h2>
      <el-button type="primary" @click="handleMarkAllRead">全部已读</el-button>
    </div>

    <!-- 筛选栏 -->
    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent="handleSearch">
        <el-form-item label="类型">
          <el-select
            v-model="filters.notification_type"
            placeholder="全部"
            clearable
            style="width: 120px"
          >
            <el-option
              v-for="opt in typeOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="优先级">
          <el-select v-model="filters.priority" placeholder="全部" clearable style="width: 100px">
            <el-option
              v-for="opt in priorityOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="filters.is_read" placeholder="全部" clearable style="width: 100px">
            <el-option
              v-for="opt in readOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="搜索">
          <el-input
            v-model="filters.keyword"
            placeholder="标题/内容"
            clearable
            style="width: 200px"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleSearch">查询</el-button>
          <el-button @click="handleReset">重置</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 通知列表 -->
    <el-card shadow="never">
      <el-table
        :data="notifications"
        v-loading="loading"
        stripe
        @row-click="handleMarkRead"
        style="cursor: pointer"
      >
        <el-table-column label="状态" width="70" align="center">
          <template #default="{ row }">
            <el-tag v-if="!row.is_read" type="danger" size="small">未读</el-tag>
            <el-tag v-else type="info" size="small">已读</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="NOTIFICATION_TYPE_COLOR_MAP[row.type] || 'info'" size="small">
              {{
                row.type === 'approval'
                  ? '审批'
                  : row.type === 'status_change'
                    ? '状态变更'
                    : '系统'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="优先级" width="80" align="center">
          <template #default="{ row }">
            <el-tag
              :type="NOTIFICATION_PRIORITY_COLOR_MAP[row.priority] || 'info'"
              size="small"
              effect="dark"
            >
              {{ row.priority === 'high' ? '高' : row.priority === 'medium' ? '中' : '低' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="title" label="标题" min-width="200" show-overflow-tooltip />
        <el-table-column prop="message" label="内容" min-width="300" show-overflow-tooltip />
        <el-table-column label="时间" width="180">
          <template #default="{ row }">
            {{ formatDateTimeFull(row.created_at) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" align="center">
          <template #default="{ row }">
            <el-button type="primary" link size="small" @click.stop="handleMarkRead(row)">
              {{ row.related_url ? '查看' : '已读' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <!-- 分页 -->
      <!-- [S1/G-①] 单向绑定（:page）：v-model 会先经 update:page 写回、current-change 后至，
           等值守卫必命中致请求不发出（EP pagination.mjs:168-171 直证）；契约注释见
           usePagedList.ts changePage。同型勿动：ContactsView:89 / RoleManage:86 /
           AuthUserManage:99 绑 refresh 别名（无守卫），行为正常 -->
      <CommonPagination
        :page="currentPage"
        v-model:page-size="pageSize"
        :total="total"
        layout="total, sizes, prev, pager, next, jumper"
        align="end"
        :hide-when-empty="false"
        @current-change="changePage"
        @size-change="handleSizeChange"
      />
    </el-card>
  </div>
</template>

<style scoped>
.notification-list {
  padding: 20px;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.page-header h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.filter-card {
  margin-bottom: 16px;
}
</style>

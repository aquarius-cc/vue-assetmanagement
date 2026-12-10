<!--
@file 资产快速扫码/输入直达组件（侧边栏兜底入口）
@component AssetQuickScan
@usedBy
  - components/AsideMenu.vue: 左侧导航栏顶部
@description
  【R4-04 兜底入口】扫码枪输入或手动粘贴，三态解析：
  1. URL → 正则抽 recordcode 直达
  2. 纯值 → getById(recordcode) 命中即跳          ┐ 两态收编 useAssetCodeResolver
  3. 未命中 → combineSearch({asset_code}) 唯一命中 │ （P3/C-1，与仪表盘告警跳转共用）
     取其 recordcode 跳                          ┘
  解析失败（零条/多条）warning 不跳。折叠态收窄为图标 + popover。
-->
<template>
  <div class="asset-quick-scan" :class="{ collapsed: isCollapsed }">
    <el-popover v-if="isCollapsed" placement="right" trigger="click" :width="280">
      <template #reference>
        <div class="scan-trigger-collapsed" title="扫码/输入资产直达">
          <el-icon><Search /></el-icon>
        </div>
      </template>
      <el-input
        v-model="inputValue"
        placeholder="扫码或输入编码"
        clearable
        :disabled="resolving"
        @keyup.enter="submit"
      >
        <template #append>
          <el-icon @click="submit"><Search /></el-icon>
        </template>
      </el-input>
    </el-popover>

    <el-input
      v-else
      v-model="inputValue"
      class="scan-input"
      placeholder="扫码枪输入 / 粘贴编码或链接"
      clearable
      :disabled="resolving"
      @keyup.enter="submit"
    >
      <template #prefix>
        <el-icon><Iphone /></el-icon>
      </template>
      <template #append>
        <el-icon class="scan-go" @click="submit"><Search /></el-icon>
      </template>
    </el-input>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Iphone, Search } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { useAppStore } from '@/stores/app'
import { useAssetCodeResolver } from '@/composables/useAssetCodeResolver'

const route = useRoute()
const router = useRouter()
const appStore = useAppStore()
// [P3/C-1] 解析链收编 useAssetCodeResolver（与 DashboardPage 告警跳转共用，DR-1）；
// store 访问封装于 resolver 内，本组件不再直接依赖 useAssetStore
const { resolve: resolveAssetCode } = useAssetCodeResolver()

const inputValue = ref('')
const resolving = ref(false)

// 折叠态由全局侧栏状态驱动（与 AsideMenu 一致）
const isCollapsed = computed(() => appStore.sidebarCollapsed)

/**
 * 从任意文本中提取 recordcode。
 * 支持：完整 URL（?code=REC-xxx 或末段路径）、JSON 二维码内容（recordcode/asset_code 键，
 * 兼容 qr_code 字段原设计的 JSON 形态）、直接粘贴的编码。
 * 维护提示：recordcode 形态若后端调整（如长度/字符集），此处正则需同步
 */
// [P1-4] 下列 3 个内部助手为 extractRecordcode 原逻辑原样下沉，未改任何判断/返回。
/** ?code= / ?recordcode= 查询参数 */
const extractFromQuery = (text: string): string | null => {
  const queryMatch = text.match(/[?&](?:code|recordcode)=([^&#\s]+)/)
  return queryMatch ? decodeURIComponent(queryMatch[1]) : null
}

/** JSON 顶层 recordcode/asset_code 键提取 */
const extractFromJsonTopLevel = (record: Record<string, unknown>): string | null => {
  for (const key of ['recordcode', 'asset_code']) {
    const val = record[key]
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return null
}

/** JSON 内部嵌套字符串值递归提取（内嵌 URL/JSON） */
const extractFromJsonNested = (record: Record<string, unknown>): string | null => {
  for (const val of Object.values(record)) {
    if (typeof val === 'string' && val.trim()) {
      const inner = extractRecordcode(val)
      if (inner) return inner
    }
  }
  return null
}

/** JSON 二维码内容（qr_code 字段 help_text 原设计形态）：提取 recordcode/asset_code 键或内部 URL */
const extractFromJson = (text: string): string | null => {
  try {
    const obj: unknown = JSON.parse(text)
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const record = obj as Record<string, unknown>
      return extractFromJsonTopLevel(record) ?? extractFromJsonNested(record)
    }
  } catch {
    // 非合法 JSON：继续按普通文本处理
  }
  return null
}

/** URL 路径段：取最后一个非空段 */
const extractFromUrlPath = (text: string): string | null => {
  if (!/^https?:\/\//i.test(text) && !text.includes('/')) return null
  const segments = text.split(/[?#]/)[0].split('/').filter(Boolean)
  const last = segments[segments.length - 1]
  return last ? decodeURIComponent(last) : null
}

const extractRecordcode = (raw: string): string | null => {
  const text = raw.trim()
  if (!text) return null
  const fromQuery = extractFromQuery(text)
  if (fromQuery) return fromQuery
  if (/^\{[\s\S]*\}$/.test(text)) return extractFromJson(text)
  const fromPath = extractFromUrlPath(text)
  if (fromPath) return fromPath
  return text
}

const goToDetail = (recordcode: string) => {
  router.push({ name: 'BasicAssetDetails', query: { code: recordcode } })
}

// [P3/C-1] 原 tryDirectRecordcodeLookup / tryCombineSearch 两态助手收编入
// useAssetCodeResolver（直查命中→入参即 recordcode；组合搜索唯一命中→其 recordcode）。
// resolver 对「多条/零条」统一返回 null 且不做提示，故此处未解析时直接落兜底文案
// （原多条专属 warning「匹配到多条资产…」移除：提示收敛到 resolver 调用方单一口径，
// 避免同一失败双重提示；AssetQuickScan.spec「两败不跳转并 warning」断言的兜底文案不变）。
const submit = async () => {
  const raw = inputValue.value.trim()
  if (!raw || resolving.value) return

  const candidate = extractRecordcode(raw)

  resolving.value = true
  try {
    if (candidate) {
      const resolved = await resolveAssetCode(candidate)
      if (resolved) {
        goToDetail(resolved)
        inputValue.value = ''
        return
      }
    }
    ElMessage.warning('未找到对应资产，请确认编码是否正确')
  } catch {
    ElMessage.warning('查询失败，请稍后重试')
  } finally {
    resolving.value = false
  }
}

// 路由变化清空输入（跳转后不留残值）
watch(
  () => route.fullPath,
  () => {
    inputValue.value = ''
  },
)
</script>

<style lang="scss" scoped>
@use '@/assets/styles/asset-operation.scss' as *;

.asset-quick-scan {
  padding: 0 12px 8px;

  .scan-input {
    width: 100%;
  }

  .scan-go {
    cursor: pointer;
  }

  &.collapsed {
    padding: 0 8px 8px;

    .scan-trigger-collapsed {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      padding: 8px 0;
      cursor: pointer;
      color: var(--el-text-color-secondary);
      border-radius: 4px;

      &:hover {
        color: var(--el-color-primary);
        background: var(--el-fill-color-light);
      }
    }
  }
}
</style>

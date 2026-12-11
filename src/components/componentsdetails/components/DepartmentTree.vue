<!--
  DepartmentTree.vue
  部门树形组件

  功能：
    - 展示部门树形结构（el-tree）
    - 支持展开/折叠
    - 支持拖拽排序（当 draggable=true）
    - 显示部门名称和人员数量
    - 层级限制6层，拖拽时校验
-->
<template>
  <div class="department-tree">
    <!-- 树标题 -->
    <div class="tree-header">
      <span class="title">部门目录</span>
      <el-button link size="small" @click="expandAll">
        <el-icon><ArrowDown /></el-icon>
        展开
      </el-button>
      <el-button link size="small" @click="collapseAll">
        <el-icon><ArrowUp /></el-icon>
        折叠
      </el-button>
    </div>

    <!-- 部门树 -->
    <el-tree
      ref="treeRef"
      :data="treeData"
      :props="treeProps"
      :draggable="draggable"
      :allow-drop="allowDrop"
      node-key="department_code"
      highlight-current
      :current-node-key="currentKey"
      :default-expanded-keys="initialExpandedKeys"
      @node-click="handleNodeClick"
      @node-drop="handleNodeDrop"
      @node-expand="handleNodeExpand"
      @node-collapse="handleNodeCollapse"
      class="tree-content"
    >
      <template #default="{ node, data }">
        <div class="tree-node" :class="{ 'is-leaf': !data.children?.length }">
          <el-icon v-if="data.children?.length" class="node-icon">
            <FolderOpened v-if="node.expanded" />
            <Folder v-else />
          </el-icon>
          <el-icon v-else class="node-icon"><Document /></el-icon>
          <span class="node-label" :title="data.department_name">
            {{ data.department_name }}
          </span>
          <el-tag
            v-if="data.employee_count !== undefined"
            size="small"
            type="info"
            class="count-tag"
          >
            {{ data.employee_count }}人
          </el-tag>
        </div>
      </template>
    </el-tree>
  </div>
</template>

<script setup lang="ts">
/**
 * 部门树形组件
 *
 * Props:
 *   - data: 部门树数据
 *   - draggable: 是否可拖拽排序
 *   - currentKey: 当前选中节点的 key
 *
 * Emits:
 *   - select: 选中节点时触发
 *   - move: 拖拽完成时触发
 *   - refresh: 需要刷新时触发
 */
import { ref, computed, watch, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowDown, ArrowUp, Folder, FolderOpened, Document } from '@element-plus/icons-vue'
import type { DepartmentSortItem, DepartmentTreeNode } from '@/types/department'
import type { DropType, ElTreeNode, ElTreeStore } from '@/types/form-helpers'
import {
  findDepartmentNode,
  getSubtreeHeight,
  isDepartmentInSubtree,
  sumSubtreeEmployees,
} from '@/utils/departmentTree'

/** 部门最大层级（level 0 起，共 6 层；与后端 models.MAX_DEPARTMENT_LEVEL 对齐） */
const MAX_DEPARTMENT_LEVEL = 5

// ==================== Props & Emits ====================

interface Props {
  /** 部门树数据 */
  data: DepartmentTreeNode[]
  /** 是否可拖拽排序 */
  draggable?: boolean
  /** 当前选中节点的 key */
  currentKey?: string | null
}

const props = withDefaults(defineProps<Props>(), {
  draggable: false,
  currentKey: null,
})

const emit = defineEmits<{
  /** 选中节点时触发 */
  (e: 'select', department: DepartmentTreeNode): void
  /** 拖拽完成时触发 */
  (
    e: 'move',
    data: {
      department_code: string
      parent_department_code: string | null
      parent_changed: boolean
      sort_items: DepartmentSortItem[]
    },
  ): void
  /** 需要刷新时触发 */
  (e: 'refresh'): void
  /** 节点展开（第6批 性能②：展开态登记，数据刷新后重放） */
  (e: 'node-expand', data: DepartmentTreeNode): void
  /** 节点折叠（第6批 性能②：展开态注销） */
  (e: 'node-collapse', data: DepartmentTreeNode): void
}>()

// ==================== 状态定义 ====================

/** 树组件引用 */
const treeRef = ref()

/** 默认展开的节点 keys（首屏冻结快照，模板绑定；初始化后不再变化） */
const initialExpandedKeys = ref<string[]>([])

/**
 * 展开态信念集（第6批 性能②）：用户手动展开/折叠与数据刷新重放的唯一真源。
 * 数据刷新（结构共享后仅值变才换根引用）经 watch → nodesMap 全量置位重放，
 * 避免 el-tree setData 重建 nodesMap 导致的展开态丢失。
 */
const expandedKeys = ref<Set<string>>(new Set())

/** 树形配置 */
const treeProps = {
  label: 'department_name',
  children: 'children',
}

// ==================== 计算属性（结构共享，第6批 性能②） ====================

/**
 * 除 children 外全字段浅比较（第6批 性能② 结构共享签名）。
 * 含 parent_department_code/level/sort_order/employee_count 等透传字段——
 * 任一变化即视为值变，不得复用旧处理节点。
 */
const shallowEqualExceptChildren = (a: DepartmentTreeNode, b: DepartmentTreeNode): boolean => {
  const keys = Object.keys({ ...a, ...b }) as Array<keyof DepartmentTreeNode>
  for (const key of keys) {
    if (key === 'children') continue
    if (a[key] !== b[key]) return false
  }
  return true
}

/**
 * 结构共享预处理（第6批 性能②）：
 * 仅当 prev 处理节点存在 && code 相同 && 除 children 外全字段相等 &&
 * 子数组引用未变时复用 prev（el-tree 不触发 setData）；否则新建。
 * 求和走 utils/departmentTree::sumSubtreeEmployees 单源（A-66）。
 * @param source 源树节点数组
 * @param prevProcessed 上一轮处理结果（首屏为 null）
 * @param prevSource 上一轮源数据（首屏为 null）
 */
const processNodes = (
  source: DepartmentTreeNode[],
  prevProcessed: DepartmentTreeNode[] | null,
  prevSource: DepartmentTreeNode[] | null,
  memo: WeakMap<DepartmentTreeNode, number>,
): DepartmentTreeNode[] => {
  const next = source.map((node, index) => {
    const prev = prevProcessed?.[index] ?? null
    const prevSrc = prevSource?.[index] ?? null

    // 子树先行递归：子数组引用不变是复用的必要条件
    const nextChildren = node.children?.length
      ? processNodes(node.children, prev?.children ?? null, prevSrc?.children ?? null, memo)
      : node.children

    const reusable =
      prev !== null &&
      prevSrc !== null &&
      prev.department_code === node.department_code &&
      shallowEqualExceptChildren(node, prevSrc) &&
      nextChildren === prev.children

    // 复用分支：prev.employee_count 为上一轮处理后值（已含子树求和），直接登记进
    // memo 即可（值未变，无需重算）；P5-2 摊还第 3 静态点。
    if (reusable) {
      memo.set(node, prev.employee_count ?? 0)
      return prev
    }

    return {
      ...node,
      label: node.department_name,
      value: node.department_code,
      // 递归人员总数（含所有子部门）——utils 单源 + memo 摊还（P5-2）
      employee_count: sumSubtreeEmployees(node, memo),
      children: nextChildren,
    }
  })

  // 数组级结构共享（第6批 性能② 关键）：map 恒产新数组，若逐节点全复用则返回
  // 旧数组引用——否则 children 引用恒不等，逐层 reusable 判定连锁失效（实测根因）。
  // 返回旧引用后 el-tree 的 setData（引用比较）不触发，nodesMap 不重建。
  if (
    prevProcessed &&
    prevProcessed.length === next.length &&
    next.every((node, index) => node === prevProcessed[index])
  ) {
    return prevProcessed
  }
  return next
}

/** 上一轮处理结果与源数据缓存（结构共享的复用基线） */
let cachedProcessed: DepartmentTreeNode[] | null = null
let cachedSource: DepartmentTreeNode[] | null = null

/**
 * 树数据（结构共享预处理后）。
 * props.data 整体替换（departmentStore.getDepartmentTree 每次返回新对象，已核实）
 * 时逐节点比对：值未变 → processNodes 内部返回旧根引用（数组级复用保证），
 * el-tree 不触发 setData；任一值变 → 新数组（仅受影响子树重建）。
 */
const treeData = computed(() => {
  // 每次求值新建 memo（P5-2 摊还）：节点级缓存随本轮 computed 生效，
  // 避免跨轮陈旧——源树整体替换时旧 memo 不再命中，仅同轮内重复求和摊还。
  const memo = new WeakMap<DepartmentTreeNode, number>()
  const next = processNodes(props.data, cachedProcessed, cachedSource, memo)
  cachedProcessed = next
  cachedSource = props.data
  return next
})

// ==================== 方法定义 ====================

/**
 * 处理节点点击
 * @param data 节点数据
 */
const handleNodeClick = (data: DepartmentTreeNode) => {
  emit('select', data)
}

/** 上一次已提示的拒绝原因键（dragover 期间 allowDrop 高频调用，避免重复弹窗） */
let lastWarnKey = ''

/**
 * 拒绝放置并提示（同一拖拽组合只提示一次）
 * @param draggingCode 被拖拽节点编码
 * @param dropCode 目标节点编码
 * @param type 放置类型
 * @param reason 拒绝原因（cycle/level）
 * @param message 提示文案
 */
const warnBlocked = (
  draggingCode: string,
  dropCode: string,
  type: DropType,
  reason: 'cycle' | 'level',
  message: string,
) => {
  const key = `${draggingCode}|${dropCode}|${type}|${reason}`
  if (lastWarnKey === key) return
  lastWarnKey = key
  ElMessage.warning(message)
}

/**
 * 判断是否允许拖拽放置
 *
 * 判定顺序（与后端 DepartmentService._validate_move_hierarchy 对齐）：
 *   1. 环判定：落点后的新父节点不能是被拖节点自身或其子树内节点
 *   2. 层级判定：新层级 + 被拖子树高度不得超过 MAX_DEPARTMENT_LEVEL
 *
 * @param draggingNode 被拖拽的节点
 * @param dropNode 目标节点
 * @param type 放置类型（before/after/inner）
 * @returns 是否允许放置
 */
const allowDrop = (draggingNode: ElTreeNode, dropNode: ElTreeNode, type: DropType): boolean => {
  const draggingData: DepartmentTreeNode = draggingNode.data
  const dropData: DepartmentTreeNode = dropNode.data

  // 落点后的新父节点：inner 为目标节点自身，before/after 为目标节点的父节点
  const newParentCode =
    type === 'inner' ? dropData.department_code : dropData.parent_department_code

  // 环判定：放到自身，或新父节点落在被拖子树内（含被拖节点自身）
  if (
    dropData.department_code === draggingData.department_code ||
    (newParentCode !== null && isDepartmentInSubtree(draggingData, newParentCode))
  ) {
    warnBlocked(
      draggingData.department_code,
      dropData.department_code,
      type,
      'cycle',
      '不能将部门移动到自己的子部门下',
    )
    return false
  }

  // 层级判定：inner 的新层级 = 目标层级 + 1；before/after 与目标节点同层
  const newLevel = type === 'inner' ? dropData.level + 1 : dropData.level
  if (newLevel + getSubtreeHeight(draggingData) > MAX_DEPARTMENT_LEVEL) {
    warnBlocked(
      draggingData.department_code,
      dropData.department_code,
      type,
      'level',
      '部门层级最多6层，无法放置到此位置',
    )
    return false
  }

  lastWarnKey = ''
  return true
}

/** 取指定上级（null 表示根层）下的兄弟节点列表 */
const getSiblingsOf = (parentCode: string | null): DepartmentTreeNode[] => {
  if (!parentCode) return props.data
  return findDepartmentNode(props.data, parentCode)?.children ?? []
}

/**
 * 计算落点后新父节点下的兄弟顺序
 *
 * 统一以 props.data 为准（el-tree 内部树在 drop 时可能已就地调整，避免时序依赖）：
 * 先剔除被拖节点，再在剩余列表上定位落点下标，因而无需再做「原下标后移则 -1」修正。
 *
 * @param draggingData 被拖拽节点数据
 * @param dropData 目标节点数据
 * @param type 放置类型
 * @param parentCode 落点后的新父节点编码
 * @returns 新父节点下所有兄弟的排序项（sort_order 从 0 递增）
 */
const buildSortItems = (
  draggingData: DepartmentTreeNode,
  dropData: DepartmentTreeNode,
  type: DropType,
  parentCode: string | null,
): DepartmentSortItem[] => {
  const siblings = getSiblingsOf(parentCode).filter(
    (node) => node.department_code !== draggingData.department_code,
  )

  let ordered: DepartmentTreeNode[]
  if (type === 'inner') {
    ordered = [...siblings, draggingData]
  } else {
    const targetIndex = siblings.findIndex(
      (node) => node.department_code === dropData.department_code,
    )
    let insertAt = siblings.length
    if (targetIndex >= 0) {
      insertAt = type === 'before' ? targetIndex : targetIndex + 1
    }
    ordered = [...siblings.slice(0, insertAt), draggingData, ...siblings.slice(insertAt)]
  }

  return ordered.map((node, index) => ({
    department_code: node.department_code,
    sort_order: index,
  }))
}

/**
 * 处理节点拖拽完成
 * @param draggingNode 被拖拽的节点
 * @param dropNode 目标节点
 * @param dropType 放置类型
 */
const handleNodeDrop = (draggingNode: ElTreeNode, dropNode: ElTreeNode, dropType: DropType) => {
  lastWarnKey = ''

  const draggingData: DepartmentTreeNode = draggingNode.data
  const dropData: DepartmentTreeNode = dropNode.data

  // 计算新的父节点业务编码
  const parentCode =
    dropType === 'inner' ? dropData.department_code : dropData.parent_department_code

  // 触发移动事件（含新父节点下的排序项，供调用方持久化 sort_order）
  emit('move', {
    department_code: draggingData.department_code,
    parent_department_code: parentCode,
    parent_changed: (draggingData.parent_department_code ?? null) !== parentCode,
    sort_items: buildSortItems(draggingData, dropData, dropType, parentCode),
  })
}
/**
 * 展开所有节点
 * 通过 el-tree 的 store 遍历所有节点并设置 expanded = true
 */
const expandAll = () => {
  const tree = treeRef.value
  if (!tree?.store) return

  const store = tree.store as ElTreeStore
  // 信念集同步（第6批 性能②）：全部节点码入 Set，数据刷新重放时保持全展开
  Object.keys(store.nodesMap).forEach((code) => expandedKeys.value.add(code))
  // 遍历 store 中的所有节点，设置展开状态
  Object.values(store.nodesMap).forEach((node: ElTreeNode) => {
    node.expanded = true
  })
}

/**
 * 折叠所有节点
 * 通过 el-tree 的 store 遍历所有节点并设置 expanded = false
 */
const collapseAll = () => {
  const tree = treeRef.value
  if (!tree?.store) return

  const store = tree.store as ElTreeStore
  // 信念集同步（第6批 性能②）：清空 Set，数据刷新重放时保持全折叠
  expandedKeys.value.clear()
  // 遍历 store 中的所有节点，设置折叠状态
  Object.values(store.nodesMap).forEach((node: ElTreeNode) => {
    node.expanded = false
  })
}

/**
 * 节点展开登记（第6批 性能②）：EP @node-expand 载荷 (data, node, instance)
 * （tree.mjs:66 实证）。add 幂等，重复登记无副作用。
 */
const handleNodeExpand = (data: DepartmentTreeNode) => {
  expandedKeys.value.add(data.department_code)
}

/**
 * 节点折叠注销（第6批 性能②）：EP @node-collapse 载荷同上（tree.mjs:65 实证）。
 * delete 幂等。
 */
const handleNodeCollapse = (data: DepartmentTreeNode) => {
  expandedKeys.value.delete(data.department_code)
}

/**
 * 刷新树
 */
const refresh = () => {
  emit('refresh')
}

// ==================== 暴露方法 ====================

defineExpose({
  expandAll,
  collapseAll,
  refresh,
})

// ==================== 监听 ====================

/** initialized 哨兵（第6批 性能②）：初始化唯一一次——判别用例「全折叠→刷新仍折叠」
 * 锚在哨兵上（误用 expandedKeys.size===0 判空必红：全折叠后 size 亦为 0） */
let initialized = false

/**
 * 数据变化（第6批 性能②）：
 * 1. 首屏初始化（唯一初始化点）：顶层节点码写入信念集并冻结模板快照；
 * 2. 每次数据变化经 nextTick（el-tree 完成 setData 重建 nodesMap 后）按信念集
 *    全量置位重放 node.expanded——结构共享复用路径下 nodesMap 不重建，重放幂等；
 *    setData 重建路径下重放恢复展开态（原实现展开态丢失的修复点）。
 * 安全性质：watch 只依赖 props.data；模板只绑冻结快照 initialExpandedKeys；
 * add/delete 幂等 → 无回环。
 */
watch(
  () => props.data,
  async (newData) => {
    if (!initialized && newData.length > 0) {
      const topCodes = newData.map((node) => node.department_code)
      expandedKeys.value = new Set(topCodes)
      initialExpandedKeys.value = [...topCodes]
      initialized = true
    }
    await nextTick()
    const tree = treeRef.value
    if (!tree?.store) return
    const store = tree.store as ElTreeStore
    Object.entries(store.nodesMap).forEach(([code, node]) => {
      node.expanded = expandedKeys.value.has(code)
    })
  },
  { immediate: true, flush: 'post' },
)
</script>

<style lang="scss" scoped>
.department-tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;

  .tree-header {
    display: flex;
    align-items: center;
    padding: 12px 16px;
    border-bottom: 1px solid var(--border-color-light);

    .title {
      font-weight: 600;
      font-size: 14px;
      color: var(--text-primary);
      margin-right: auto;
    }
  }

  .tree-content {
    flex: 1;
    overflow: auto;
    padding: 8px 4px 8px 0;

    .tree-node {
      display: flex;
      align-items: center;
      width: 100%;
      padding: 4px 4px 4px 0;

      &.is-leaf {
        padding-left: 8px;
      }

      .node-icon {
        margin-right: 8px;
        color: var(--text-secondary);
        font-size: 16px;
      }

      .node-label {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 14px;
      }

      .count-tag {
        margin-left: 4px;
        font-size: 14px;
      }
    }
  }
}
</style>

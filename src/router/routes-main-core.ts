/**
 * @file /main 子路由——核心管理段（Dashboard/通知/资产详情/合同/分类/仓库/员工）
 * @module src/router/routes-main-core
 * @exports
 *   - routesMainCore: RouteRecordRaw[]
 * @callers
 *   - src/router/routes-main.ts
 * @dependsOn
 *   - vue-router (RouteRecordRaw 类型)
 */

import type { RouteRecordRaw } from 'vue-router'

/**
 * [P3/C-3] AssetContentDetails 的「孙级子路由」名单（单一真源，DR-1）。
 * 判定 isChildRouteActive 用名字白名单替代旧 `matched.length > 3` 魔法值：
 * 路由层级调整（增删中间层）不再破坏判定；名单与下方 children 定义同步维护。
 * 注意：AssetGroupedContent（grouped 分支）是 AssetDetails 的直接子记录而非
 * AssetContentDetails 的孙路由，不在名单内。
 */
export const ASSET_CONTENT_CHILD_ROUTE_NAMES: readonly string[] = [
  'BasicAssetDetails',
  'AssetForm',
  'AssetBatchImport',
]

export const routesMainCore: RouteRecordRaw[] = [
  {
    path: '', // 空路径作为默认子路由
    name: 'Dashboard',
    component: () => import('@/components/DashboardPage.vue'),
    meta: {
      title: '首页',
      requiresAuth: true,
    },
  },
  {
    path: 'notifications',
    name: 'NotificationList',
    component: () => import('@/views/NotificationList.vue'),
    meta: {
      title: '通知中心',
      requiresAuth: true,
    },
  },
  {
    path: 'assetdetails', // 子路由不需要以/开头
    name: 'AssetDetails',
    component: () => import('@/components/AssetDetails.vue'),
    meta: {
      title: '资产管理',
      requiresAuth: true,
      showPageHeader: true,
    },
    children: [
      {
        // 【L-1 落地】分组展开入口（/main/assetdetails/grouped）：静态段 'grouped'
        // 在 vue-router 评分中高于下方动态段 `:asset_code?`，故必命中本路由。
        // 刻意不设 keepAlive：资产详情条原 keepAlive/componentName 死配置已随
        // BF-079 方案② 删除（2026-10-13）——MainView keep-alive 的 include 匹配
        // 的是本层容器 vnode __name='AssetDetails'，孙层组件名 'AssetContentDetails'
        // 永不命中、缓存从未生效；资产详情子树**有意不缓存**，返回重置为预期行为。
        // 【复用真相·BF-078 需求3 二轮修正】分组/扁平互切的实例复用风险由
        // AssetDetails 的 <router-view :key> 消解（vue-router h(ViewComponent)
        // 不带 key，同组件同位置必复用、setup 不重跑）；key 取本容器直接子记录名，
        // 见 AssetDetails.vue 与 AssetDetails.spec a/b 用例。
        path: 'grouped',
        name: 'AssetGroupedContent',
        component: () => import('@/components/componentsdetails/AssetContentDetails.vue'),
        props: { enableGrouping: true },
        meta: {
          title: '资产分组展开',
          requiresAuth: true,
          showPageHeader: true,
        },
      },
      {
        // path: 'details', // 空路径作为默认子路由
        path: ':asset_code?', // 空路径作为默认子路由
        name: 'AssetContentDetails',
        component: () => import('@/components/componentsdetails/AssetContentDetails.vue'),
        meta: {
          title: '资产详情',
          requiresAuth: true,
        },
        children: [
          {
            path: 'basicassetdetails',
            name: 'BasicAssetDetails',
            component: () => import('@/components/componentsdetails/detils/BasicAssetDetails.vue'),
            meta: {
              title: '资产基本信息',
              requiresAuth: true,
            },
          },

          {
            path: 'assetform',
            name: 'AssetForm',
            component: () => import('@/components/componentsdetails/detils/AssetForm.vue'),
            meta: {
              title: '资产录入/编辑',
              requiresAuth: true,
              write: true, // [M-19] 写语义标记：仅写 deny 兜底判据
              // [R-3/M-RC-07] 子路由独立加固：父级 AssetContentDetails 为只读列表，
              // meta 不可上提（否则连带拦掉 basicassetdetails 只读详情）
              requiredMinRole: 'asset_admin',
            },
          },
          {
            path: 'assetbatchimport',
            name: 'AssetBatchImport',
            component: () => import('@/components/componentsdetails/detils/AssetBatchImport.vue'),
            meta: {
              title: '资产批量导入',
              requiresAuth: true,
              write: true, // [M-19] 写语义标记：仅写 deny 兜底判据
              // [R-3/M-RC-07] 批量导入为写入操作，门槛同 AssetForm
              requiredMinRole: 'asset_admin',
            },
          },
        ],
      },
    ],
  },
  {
    path: 'contractdetails',
    name: 'ContractDetails',
    component: () => import('@/components/componentsdetails/ContractDetails.vue'),
    meta: {
      title: '合同管理',
      requiresAuth: true,
      showPageHeader: true,
      requiredMinRole: 'system_admin',
      keepAlive: true, // 添加缓存标识（统一使用小写 keepAlive，与 MainView.vue 中的 filter 一致）
      componentName: 'ContractDetails', // 组件名称（需与组件定义的name一致）
    },
    children: [
      {
        path: 'contractofdetails',
        name: 'ContractOfDetails',
        component: () => import('@/components/componentsdetails/detils/ContractOfDetails.vue'),
        props: (route) => ({ code: route.query.code }), // 传递 query 参数到子组件
        meta: {
          title: '合同详情',
          requiresAuth: true,
        },
      },
      {
        path: 'contractform',
        name: 'ContractForm',
        component: () => import('@/components/componentsdetails/detils/ContractForm.vue'),
        meta: {
          title: '合同表格',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/contractdetails 已是显式门槛
        },
      },

      {
        path: 'contractbatchimport',
        name: 'ContractBatchImport',
        component: () => import('@/components/componentsdetails/detils/ContractBatchImport.vue'),
        meta: {
          title: '合同批量导入',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/contractdetails 已是显式门槛
        },
      },
    ],
  },

  {
    path: 'assettypedetails',
    name: 'AssetTypeDetails',
    component: () => import('@/components/componentsdetails/AssetTypeDetails.vue'),
    meta: {
      title: '资产分类类型管理',
      requiresAuth: true,
      showPageHeader: true,
      requiredMinRole: 'system_admin',
      keepAlive: true, // 添加缓存标识（统一使用小写 keepAlive）
      componentName: 'AssetTypeDetails', // 组件名称（需与组件定义的name一致）
    },
    children: [
      {
        path: 'assettypeform',
        name: 'AssetTypeForm',
        component: () => import('@/components/componentsdetails/detils/AssetTypeForm.vue'),
        meta: {
          title: '资产分类类型表格',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/assettypedetails 已是显式门槛
        },
      },
      {
        path: 'assettypebatchimport',
        name: 'AssetTypeBatchImport',
        component: () => import('@/components/componentsdetails/detils/AssetTypeBatchImport.vue'),
        meta: {
          title: '资产分类批量导入',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/assettypedetails 已是显式门槛
        },
      },
    ],
  },
  {
    path: 'storagedetails',
    name: 'StorageDetails',
    component: () => import('@/components/componentsdetails/StorageDetails.vue'),
    meta: {
      title: '仓库管理',
      requiresAuth: true,
      showPageHeader: true,
      requiredMinRole: 'system_admin',
      keepAlive: true,
      componentName: 'StorageDetails', // 组件名称（需与组件定义的name一致）
    },
    children: [
      {
        path: 'storageform',
        name: 'StorageForm',
        component: () => import('@/components/componentsdetails/detils/StorageForm.vue'),
        meta: {
          title: '仓库录入/编辑',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/storagedetails 已是显式门槛
        },
      },
      {
        path: 'storagebatchimport',
        name: 'StorageBatchImport',
        component: () => import('@/components/componentsdetails/detils/StorageBatchImport.vue'),
        meta: {
          title: '仓库批量导入',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/storagedetails 已是显式门槛
        },
      },
    ],
  },
  {
    path: 'userdetails',
    name: 'UserDetails',
    component: () => import('@/components/componentsdetails/UserDetails.vue'),
    meta: {
      title: '员工管理',
      requiresAuth: true,
      showPageHeader: true,
      requiredMinRole: 'system_admin',
      keepAlive: true, // 添加缓存标识（统一使用小写 keepAlive）
      componentName: 'UserDetails', // 组件名称（需与组件定义的name一致）
    },
    children: [
      {
        path: 'userform',
        name: 'UserForm',
        component: () => import('@/components/componentsdetails/detils/UserForm.vue'),
        meta: {
          title: '用户录入/编辑',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/userdetails 已是显式门槛
        },
      },
      {
        path: 'userbatchimport',
        name: 'UserBatchImport',
        component: () => import('@/components/componentsdetails/detils/UserBatchImport.vue'),
        meta: {
          title: '批量导入用户',
          requiresAuth: true,
          write: true, // [M-19] 写语义标记：白名单前缀 /main/userdetails 已是显式门槛
        },
      },
    ],
  },
]

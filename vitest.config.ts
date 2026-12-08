process.env.TZ = 'Asia/Shanghai'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
    setupFiles: ['./src/test/setup.ts'],
    // 【Q-05】限制 worker 数量以消除随机失败（"worker process failed to exit" /
    // happy-dom 环境 teardown 竞态）。原默认值按 CPU 核数派生，在多核开发机上
    // 会同时拉起过多 happy-dom 实例，导致用例随机红灯。
    // 4 是实测稳定值：全量 1878 用例 67s 通过，且不影响覆盖率统计口径。
    // 如需提速可用 `npx vitest run --maxWorkers=8` 单次覆盖，不改本配置。
    maxWorkers: 4,
    env: {
      VITE_TOKEN_CRYPTO_KEY: 'test_asset_mgmt_key',
      // 与 api/config.ts 的 EXPORT_MAX_ROWS_FALLBACK 保持一致（见 CT-1 测试口径说明）
      VITE_EXPORT_MAX_ROWS: '10000',
    },
    globals: true,
    include: ['src/**/*.{test,spec}.{js,ts}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts', 'src/**/*.vue'],
      exclude: ['src/**/*.d.ts', 'src/**/__tests__/**', 'src/test/**', 'src/types/**', 'src/router/index.ts'],
      thresholds: {
        // 【P2-2 分层棘轮】无前缀 key = 全局并集（含 .vue），会把 80 拖到 42% 直接假红。
        // 故 ts 与 vue 两层各自设前缀阈值，不再设无前缀全局阈值。
        'src/**/*.ts': {
          statements: 80,
          branches: 80,
          functions: 80,
          lines: 80,
        },
        'src/stores/**/*.ts': {
          statements: 90,
          branches: 90,
          functions: 90,
          lines: 90,
        },
        // 【P2-2 分层棘轮】.vue 单独成层，阈值 N 取实测基线（含 .vue 后的实测值）。
        // 棘轮语义 = 只升不降：覆盖率上移后需手工同步调高本块，回吐则 CI 红。
        // 2026-10-12 基线（120 个 .vue，绝大多数零覆盖）：语句 12.98 / 分支 11.66 / 函数 10.95 / 行 13.11。
        // 2026-10-30 重基（M-27/M-25，121 个 .vue，RoleManage/AuthUserManage 补挂载测试
        // 后两页由零覆盖升至 ~48%）：语句 21.14 / 分支 19.03 / 函数 18.66 / 行 21.36。
        // [批次4] S9 三档补测 + S10 四页重构后实测（v8 provider，行覆盖由语句/分支/函数
        // 所在行派生聚合）：语句 40.83 / 分支 25.98 / 函数 24.97 / 行 41.59。
        // [批次4] C8/M-16 重基（122 个 .vue，C1~C7 收敛 + 行为锁/护栏补测后实测）：
        // 语句 42.68 / 分支 27.80 / 函数 27.03 / 行 43.71。
        // 【MA-23 / N-11，2026-11-18】DepartmentTree 补测（15 用例，原 2.4% 语句覆盖）后实测：
        // 语句 43.70 / 分支 28.55 / 函数 27.84 / 行 44.69（123 个 .vue）。
        // [批次5] M-FE-01/M-FE-02 防重/委托接线组件测试补齐（2026-11-25）后实测：
        // 语句 46.71 / 分支 31.88 / 函数 30.08 / 行 47.66（122 个 .vue，coverage 口径）。
        // [CT-4/SearchBar] unexpected width NaN 回归用例补齐（2026-11-27）后实测：
        // 语句 47.75 / 分支 33.16 / 函数 30.76 / 行 48.75（122 个 .vue，coverage 口径）。
        // [批次1/S1–S4+search启用] 阈值处置（2026-12-08）：本地工作树实测 52.04/38.83/36.25/53.24
        // 曾拟上调，但 CI 纯提交态 .vue 仅 48.15/33.59/31.21/49.18——差量源自他人 WIP 两个
        // 未提交 spec（editFormRouteContract + ChangePasswordDialog，62 例）；工作树口径不可
        // 作棘轮基线（须锚定可独立复现的提交态）。故**维持 47.4/32.8/30.4/48.4**（对纯提交态
        // 全过）；WIP 提交后覆盖率自然上移，届时按 T14 口径 floor_0.1(实测−0.30) 重议上调。
        // 文档侧漂移（2026-11-27 上调未回写）由 frontend-testing-rules.md v1.12 补记。
        // 阈值取值口径（T14 v1.11 起）：阈值 = 实测 − 0.30pt 缓冲，按 0.1 粒度向下取整，
        // 保证实测与阈值之间恒留 ≥0.30pt 余量；取代 v1.9 的「仅留取整残差 0.00~0.09pt」
        // 口径——余量过薄正是 MA-23 N-11（余量仅 0.03pt、微小波动即击穿门禁）的根因。
        'src/**/*.vue': {
          statements: 47.4,
          branches: 32.8,
          functions: 30.4,
          lines: 48.4,
        },
      },
    },
  },
})

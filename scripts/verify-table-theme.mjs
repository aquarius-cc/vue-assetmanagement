/**
 * C-24 运行时读数探针：4 类矩阵页 × 明暗双主题 × dev/preview
 * 前置：reports/storage-state.json（gitignored，人工 headed 登录生成）
 * 用法：node scripts/verify-table-theme.mjs --mode dev|preview --base-url <url> [--theme light|dark|both]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// 参数解析
const args = process.argv.slice(2)
const mode = args.find(a => a.startsWith('--mode='))?.slice(7) || 'dev'
const baseUrl = args.find(a => a.startsWith('--base-url='))?.slice(11)
const themeArg = args.find(a => a.startsWith('--theme='))?.slice(8) || 'both'
const storageStatePath = args.find(a => a.startsWith('--storage-state='))?.slice(16) 
  || resolve(import.meta.dirname, '../reports/storage-state.json')
const outDir = args.find(a => a.startsWith('--out-dir='))?.slice(10)
  || resolve(import.meta.dirname, '../../docs/Review/ExpiredAuditReport/table-theme-walkthrough')

if (!baseUrl) {
  console.error('缺少必需参数：--base-url=<url>')
  process.exit(1)
}
if (!existsSync(storageStatePath)) {
  console.error(`缺少登录态：先 headed 登录并保存 ${storageStatePath}`)
  process.exit(1)
}
mkdirSync(outDir, { recursive: true })

// ===== Bearer 会话注入（修复 refresh token 黑名单导致的守卫登出）=====
// 根因：storage-state 的 refresh_token 可能被服务端轮换黑名单（M-08 ROTATE_REFRESH_TOKENS），
// cookie 通道守卫只走 refresh 验证 → 401 → handleAuthFailure 登出弹回 /login。
// 对策：从 storage-state 提取仍有效的 access_token，经 XOR+Base64 混淆（与
// src/utils/tokenObfuscator.ts 同构）写入 localStorage，并以 Mobile UA 使
// detectAuthChannel 判 bearer（VITE_AUTH_CHANNEL=auto 时 isMobileDevice 决定通道），
// 守卫走 restoreBearerSession 从混淆存储恢复会话，绕过失效 refresh。
// 密钥按 mode 分流读取（不打印）：dev → .env.development；preview/prod →
// .env.production.local（CI 模拟注入源，:4 实有 VITE_TOKEN_CRYPTO_KEY）优先、
// .env.production 兜底（该文件 :14 密钥被注释，单读它会漏密钥致混淆失败）。
// 漏读 .local 曾致 preview 探针全 NAV_FAILED（debug-preview.mjs 用 .local 密钥
// 注入后 4173 正常渲染 6 行零错误，实证根因）。

function readEnvValue(envFile, key) {
  const fullPath = resolve(import.meta.dirname, '..', envFile)
  if (!existsSync(fullPath)) return null
  const content = readFileSync(fullPath, 'utf-8')
  const match = content.match(new RegExp(`^${key}=(.+)$`, 'm'))
  return match ? match[1].trim() : null
}

function xorEncrypt(text, key) {
  let result = ''
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length))
  }
  // 与浏览器 btoa(encodeURIComponent(result)) 同构
  return Buffer.from(encodeURIComponent(result), 'utf-8').toString('base64')
}

// 从 storage-state 提取 access_token 与混淆密钥
const storageState = JSON.parse(readFileSync(storageStatePath, 'utf-8'))
const accessToken = storageState.cookies?.find(c => c.name === 'asset_access_token')?.value
// 密钥按 mode 分流：dev → .env.development；preview → .env.production.local（CI 模拟
// 注入源，:4 实有密钥）优先、.env.production 兜底（:14 被注释，单读会漏）。
const cryptoKey =
  mode === 'dev'
    ? readEnvValue('.env.development', 'VITE_TOKEN_CRYPTO_KEY')
    : readEnvValue('.env.production.local', 'VITE_TOKEN_CRYPTO_KEY') ||
      readEnvValue('.env.production', 'VITE_TOKEN_CRYPTO_KEY')

if (!accessToken || !cryptoKey) {
  console.error('缺少 access_token 或 VITE_TOKEN_CRYPTO_KEY，无法注入 bearer 会话')
  process.exit(1)
}

// JWT payload 解码（获取 auth_id / role 构造 authInfo）
const jwtPayload = JSON.parse(
  Buffer.from(accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8')
)
const authInfo = {
  auth_id: jwtPayload.user_id,
  auth_username: 'whdtadmin', // 从 JWT user_id 反查或硬编码（探针专用）
  isactive: true,
}

// XOR 混淆编码（与 tokenObfuscator.ts:49-55 同构）
const encodedAccess = xorEncrypt(accessToken, cryptoKey)
const encodedRefresh = xorEncrypt('probe-bearer-refresh-placeholder', cryptoKey) // bearer 恢复需三键齐备，refresh 用占位（探针不依赖 refresh 刷新）
const encodedAuthInfo = xorEncrypt(JSON.stringify(authInfo), cryptoKey)

// addInitScript：每页加载前注入 localStorage（在应用 JS 执行前）
const bearerInitScript = `
  localStorage.setItem('access_token', ${JSON.stringify(encodedAccess)});
  localStorage.setItem('refresh_token', ${JSON.stringify(encodedRefresh)});
  localStorage.setItem('authInfo', ${JSON.stringify(encodedAuthInfo)});
`

console.log('✓ Bearer 会话注入已启用（绕过 refresh 黑名单）')

// 期望值（EP 源码实证：table.scss:218 tr 背景、:665-668 hover 涂 td）
const EXPECT = {
  light: { before: 'rgb(255, 255, 255)', hover: 'rgb(245, 247, 250)' },
  dark: { before: 'rgb(29, 30, 31)', hover: 'rgb(43, 43, 44)' },
}

// 矩阵定义（6 hover 项 + 1 展开项）
const MATRIX = [
  { id: 'commonlist-outasset', url: '/main/outassetdetails', type: 'hover' },
  { id: 'commonlist-damaged', url: '/main/damagedassetdetails', type: 'hover' },
  { id: 'direct-auditlog', url: '/main/auditlogdetails', type: 'hover' },
  { id: 'fixed-role', url: '/main/roledetails', type: 'fixed', hasStripe: true },
  { id: 'fixed-authuser', url: '/main/authusermanage', type: 'fixed', hasStripe: true },
  { id: 'dialog-dept-batch-add', url: '/main/departmentmanagement', type: 'dialog' },
  { id: 'expand-grouped', url: '/main/assetdetails/grouped', type: 'expand' },
]

// 选择器（排除 striped 行：EP table.scss:560-564 striped 用 fill-color-lighter）
const ROW_SEL = 'tr.el-table__row:not(.el-table__row--striped)'
const CELL_SEL = 'td.el-table__cell'
const FIXED_RIGHT_SEL = 'td.el-table-fixed-column--right'
const EXPAND_ICON_SEL = '.el-table__expand-icon'
const EXPANDED_CELL_SEL = 'td.el-table__expanded-cell'

// Mobile UA：VITE_AUTH_CHANNEL=auto 时 detectAuthChannel 经 isMobileDevice 判通道，
// Mobile UA → bearer → 守卫走 restoreBearerSession（读混淆存储），绕过失效 refresh。
// 不影响表格样式读数（UA 仅改通道判定与移动端布局类，EP 表格主题令牌与 UA 无关）。
const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  storageState: storageStatePath,
  viewport: { width: 1440, height: 900 },
  userAgent: MOBILE_UA,
})
// 每页加载前注入混淆存储（应用 JS 执行前生效）
await context.addInitScript(bearerInitScript)
const page = await context.newPage()

const readings = []
const failures = []

/**
 * 切换主题并等待生效
 */
async function setTheme(theme) {
  const isDark = theme === 'dark'
  await page.evaluate((dark) => {
    localStorage.setItem('theme', dark ? 'dark' : 'light')
    document.documentElement.classList.toggle('dark', dark)
  }, isDark)
  await page.reload({ waitUntil: 'domcontentloaded' })
  
  // 等待 html 类匹配
  await page.waitForFunction((dark) => {
    const hasDark = document.documentElement.classList.contains('dark')
    return hasDark === dark
  }, isDark, { timeout: 5000 })
}

/**
 * 等待元素可见并稳定（settle 轮询：连续两次采样一致）
 */
async function waitForStableBg(locator, timeoutMs = 1500) {
  const start = Date.now()
  let lastBg = null
  let stableCount = 0
  
  while (Date.now() - start < timeoutMs) {
    const bg = await locator.evaluate(el => getComputedStyle(el).backgroundColor)
    if (bg === lastBg) {
      stableCount++
      if (stableCount >= 2) return { bg, settleMs: Date.now() - start }
    } else {
      stableCount = 0
      lastBg = bg
    }
    await page.waitForTimeout(60)
  }
  
  // 超时返回最后值
  const bg = await locator.evaluate(el => getComputedStyle(el).backgroundColor)
  return { bg, settleMs: Date.now() - start }
}

/**
 * 处理单个矩阵项
 */
async function processItem(item, theme) {
  const { id, url, type } = item
  const result = {
    itemId: id,
    url,
    theme,
    mode,
    status: 'OK',
    error: null,
    before: null,
    hover: null,
    fixedBefore: null,
    fixedHover: null,
    expandBg: null,
    expected: EXPECT[theme],
    settleMs: null,
  }
  
  try {
    // 导航
    await page.goto(baseUrl + url, { waitUntil: 'domcontentloaded' })
    
    // 检查是否跳转到 /login（登录态失效）
    if (page.url().includes('/login')) {
      result.status = 'AUTH_REQUIRED'
      result.error = '登录态失效，跳转到 /login'
      return result
    }
    
    // 切换主题
    await setTheme(theme)
    
    // 特殊处理：dialog 项需先点击「批量新增」
    if (type === 'dialog') {
      const batchBtn = page.getByRole('button', { name: /批量新增/ }).first()
      await batchBtn.waitFor({ state: 'visible', timeout: 10000 })
      await batchBtn.click()
      
      // 等待弹窗
      const dialog = page.locator('.el-dialog').first()
      await dialog.waitFor({ state: 'visible', timeout: 10000 })
      
      // 在弹窗内定位表格行
      const row = dialog.locator(ROW_SEL).first()
      await row.waitFor({ state: 'visible', timeout: 10000 })
      
      // 读取 before（tr 背景）
      const before = await row.evaluate(el => getComputedStyle(el).backgroundColor)
      result.before = before
      
      // hover 后读 td
      const cell = row.locator(CELL_SEL).first()
      await cell.hover()
      const { bg: hover, settleMs } = await waitForStableBg(cell)
      result.hover = hover
      result.settleMs = settleMs
      
      // 关闭弹窗
      await page.keyboard.press('Escape')
      await page.waitForTimeout(500)
    }
    
    // 特殊处理：expand 项需点击展开图标
    else if (type === 'expand') {
      await setTheme('dark') // 强制暗色（ID-2 只在暗色暴露）
      
      // setTheme 含 reload，分组数据异步加载——先等汇总行渲染（≤15s），
      // 否则 reload 后立即 count() 会因数据未到位误判 NO_EXPAND_ICON（实测时序陷阱）
      const firstRow = page.locator(ROW_SEL).first()
      await firstRow.waitFor({ state: 'visible', timeout: 15000 })
      
      const expandIcon = page.locator(EXPAND_ICON_SEL).first()
      const count = await expandIcon.count()
      if (count === 0) {
        result.status = 'NO_EXPAND_ICON'
        result.error = '页面无展开图标（可能无分组数据）'
        return result
      }
      
      await expandIcon.click()
      
      const expandedCell = page.locator(EXPANDED_CELL_SEL).first()
      await expandedCell.waitFor({ state: 'visible', timeout: 10000 })
      
      // 清悬停（EP table.scss:113 expanded-cell:hover transparent!important）
      await page.mouse.move(0, 0)
      await page.waitForTimeout(120)
      
      const expandBg = await expandedCell.evaluate(el => getComputedStyle(el).backgroundColor)
      result.expandBg = expandBg
      
      // 截图留证
      await page.screenshot({ path: resolve(outDir, `${mode}-${theme}-${id}.png`) })
      
      // 检查是否白框暴露（期望暗色行底 rgb(29,30,31)，白框则 rgb(255,255,255)）
      if (expandBg === 'rgb(255, 255, 255)') {
        result.status = 'WHITE_BOX_EXPOSED'
        result.error = 'ID-2 白框暴露：展开单元格底色为 rgb(255,255,255) 而非期望 rgb(29,30,31)'
      }
    }
    
    // 标准 hover 项（含 fixed 列）
    else {
      const row = page.locator(ROW_SEL).first()
      await row.waitFor({ state: 'visible', timeout: 15000 })
      await row.scrollIntoViewIfNeeded()
      
      // 读取 before（tr 背景）
      const before = await row.evaluate(el => getComputedStyle(el).backgroundColor)
      result.before = before
      
      // fixed 列额外读 fixed-right td
      if (type === 'fixed') {
        const fixedCell = row.locator(FIXED_RIGHT_SEL).first()
        const fixedBefore = await fixedCell.evaluate(el => getComputedStyle(el).backgroundColor)
        result.fixedBefore = fixedBefore
      }
      
      // hover 后读 td
      const cell = row.locator(CELL_SEL).first()
      await cell.hover()
      const { bg: hover, settleMs } = await waitForStableBg(cell)
      result.hover = hover
      result.settleMs = settleMs
      
      // fixed 列额外读 fixed-right td hover
      if (type === 'fixed') {
        const fixedCell = row.locator(FIXED_RIGHT_SEL).first()
        const fixedHover = await fixedCell.evaluate(el => getComputedStyle(el).backgroundColor)
        result.fixedHover = fixedHover
      }
      
      // 清悬停
      await page.mouse.move(0, 0)
      await page.waitForTimeout(100)
    }
    
    // 校验期望值
    // expand 项：独立按 expandBg 判定（ID-2 只读展开单元格底色，无 before/hover 语义）；
    // 暗色期望行底 rgb(29,30,31)，白框 rgb(255,255,255) → WHITE_BOX_EXPOSED（先红证据）。
    // 亮色展开格底 = blank 同源 #fff 属预期（桥接前亮暗同值），仅记录不判红。
    if (type === 'expand') {
      const expectedExpandBg = theme === 'dark' ? 'rgb(29, 30, 31)' : null
      if (theme === 'dark') {
        if (result.expandBg === 'rgb(255, 255, 255)') {
          result.status = 'WHITE_BOX_EXPOSED'
          result.error = 'ID-2 白框暴露：暗色展开单元格底色 rgb(255,255,255) 而非期望行底 rgb(29,30,31)'
        } else if (result.expandBg !== expectedExpandBg) {
          result.status = 'MISMATCH'
          result.error = `展开格底色异常：${result.expandBg}（既非白框也非期望行底 rgb(29,30,31)）`
        }
      }
      // 亮色 expand 项：仅记录 expandBg，不判红（before/hover 对 expand 无意义）
      return result
    }

    const expected = EXPECT[theme]
    const beforeOk = result.before === expected.before
    const hoverOk = result.hover === expected.hover

    if (type === 'fixed') {
      const fixedBeforeOk = result.fixedBefore === expected.before
      const fixedHoverOk = result.fixedHover === expected.hover
      if (!beforeOk || !hoverOk || !fixedBeforeOk || !fixedHoverOk) {
        result.status = 'MISMATCH'
        result.error = `读数不符：before=${result.before}(期望${expected.before}), hover=${result.hover}(期望${expected.hover}), fixedBefore=${result.fixedBefore}, fixedHover=${result.fixedHover}`
      }
    } else if (!beforeOk || !hoverOk) {
      result.status = 'MISMATCH'
      result.error = `读数不符：before=${result.before}(期望${expected.before}), hover=${result.hover}(期望${expected.hover})`
    }
    
    // 截图（hover 项）
    if (type !== 'expand') {
      await page.screenshot({ path: resolve(outDir, `${mode}-${theme}-${id}.png`) })
    }
    
  } catch (err) {
    result.status = 'NAV_FAILED'
    result.error = err.message.slice(0, 200)
  }
  
  return result
}

// 主循环：主题 × 矩阵
const themes = themeArg === 'both' ? ['light', 'dark'] : [themeArg]
for (const theme of themes) {
  for (const item of MATRIX) {
    const result = await processItem(item, theme)
    readings.push(result)
    
    if (result.status !== 'OK') {
      failures.push(result)
    }
    
    console.log(`${result.theme}/${result.itemId}: ${result.status}`)
  }
}

await browser.close()

// 写出 JSON
const jsonPath = resolve(outDir, `readings-${mode}.json`)
writeFileSync(jsonPath, JSON.stringify({ mode, baseUrl, readings, failures }, null, 2))

// 写出 Markdown conclusion
const mdLines = [
  `# C-24 运行时读数（${mode}）`,
  '',
  `- 矩阵 ${readings.filter(r => ['OK','MISMATCH','WHITE_BOX_EXPOSED'].includes(r.status)).length} 项，失败 ${failures.length} 项`,
  `- 基线：${baseUrl}`,
  `- 日期：${new Date().toISOString().slice(0, 10)}`,
  '',
  '| 主题 | 页面 | before | hover | 状态 |',
  '|:--|:--|:--|:--|:--|',
]

for (const r of readings.filter(r => ['OK','MISMATCH','WHITE_BOX_EXPOSED'].includes(r.status))) {
  mdLines.push(`| ${r.theme} | ${r.itemId} | ${r.before || 'N/A'} | ${r.hover || 'N/A'} | ${r.status} |`)
}

mdLines.push('', '## 详情', '')
for (const f of failures) {
  mdLines.push(`### ${f.theme}/${f.itemId}`)
  mdLines.push(`- 状态：${f.status}`)
  mdLines.push(`- 错误：${f.error}`)
  if (f.expandBg) mdLines.push(`- 展开单元格底色：${f.expandBg}`)
  mdLines.push('')
}

const mdPath = resolve(outDir, `conclusion-${mode}.md`)
writeFileSync(mdPath, mdLines.join('\n'))

console.log(`\n✓ 读数已保存至 ${jsonPath}`)
console.log(`✓ 结论已保存至 ${mdPath}`)

// 退出码：全部 OK 才为 0
if (failures.length > 0) {
  console.error(`\n✗ ${failures.length} 项失败，退出码 1`)
  process.exit(1)
} else {
  console.log('\n✓ 全部矩阵项通过，退出码 0')
  process.exit(0)
}
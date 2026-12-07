// 中英两遍渲染冒烟：Windows 的 cmd 不认 `SMOKE_EN=1 node ...` 这种写法，
// 所以由 Node 自己起两遍 render-smoke.mjs，跨平台都能用。
// 运行：npm run smoke（或 node scripts/smoke.mjs）
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, 'render-smoke.mjs')
const passes = [
  { label: '中文', env: {} },
  { label: 'English', env: { SMOKE_EN: '1' } },
]

for (const pass of passes) {
  const env = Object.assign({}, process.env, pass.env)
  if (!pass.env.SMOKE_EN) delete env.SMOKE_EN
  const result = spawnSync(process.execPath, [script], { stdio: 'inherit', env })
  if (result.error) {
    console.error(pass.label + ' 渲染冒烟没跑起来：' + result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(pass.label + ' 渲染冒烟失败（退出码 ' + result.status + '）')
    process.exit(result.status || 1)
  }
}

console.log('两遍渲染冒烟都通过（中文 + English）')

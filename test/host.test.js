import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { apply, createSkillWatcher, inject, name, refreshSkillCatalog } from '../lib/index.js'

function mockRes() {
  return {
    status: 0,
    headers: {},
    body: null,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(body) {
      this.body = body
    },
  }
}

test('apply 注册 list / stamp / refresh / settings / fresh / apply / import / rename / desc 九条路由', async () => {
  const registered = []
  const ctx = {
    webServer: {
      register(route) {
        registered.push(route)
        return () => {}
      },
    },
    effect(fn) {
      return fn()
    },
    emit() {},
  }

  apply(ctx, { adoptAtStart: false })

  assert.equal(name, 'dsh-skill-order')
  assert.deepEqual(inject, ['webServer', 'llm', 'skills'])
  assert.equal(registered.length, 9)
  assert.equal(registered[0].kind, 'exact')
  assert.equal(registered[0].path, '/api/dsh-skill-order/list')
  assert.equal(registered[1].path, '/api/dsh-skill-order/stamp')
  assert.equal(registered[2].path, '/api/dsh-skill-order/refresh')
  assert.equal(registered[3].path, '/api/dsh-skill-order/settings')
  assert.equal(registered[4].path, '/api/dsh-skill-order/fresh')
  assert.equal(registered[5].path, '/api/dsh-skill-order/apply')
  assert.equal(registered[6].path, '/api/dsh-skill-order/import')
  assert.equal(registered[7].path, '/api/dsh-skill-order/rename')
  assert.equal(registered[8].path, '/api/dsh-skill-order/desc')

  const res = mockRes()
  await registered[0].handler({ method: 'GET', socket: { remoteAddress: '127.0.0.1' } }, res)
  assert.equal(res.status, 200)
  const data = JSON.parse(Buffer.from(res.body).toString('utf8'))
  assert.equal(data.ok, true)
  assert.ok(data.count >= 40, '技能总数异常：' + data.count)
  assert.equal(data.skills.length, data.count)
  assert.match(String(data.stamp), /^[0-9a-f]{16}$/, 'list 必须带 16 位指纹')
  assert.ok(Array.isArray(data.extras), 'list 要带回插件/内置等其他来源的技能')
  assert.ok(Array.isArray(data.groups), 'list 要带回分组元数据')
  for (const group of data.groups) {
    assert.ok(['user', 'bundled', 'provider'].includes(group.id), '分组 id 不认识：' + group.id)
  }
  assert.ok(Array.isArray(data.roots) && data.roots.length >= 1, 'list 要带回可导入的技能根')
  const userGroup = data.groups.find((g) => g.id === 'user')
  assert.ok(userGroup && userGroup.sortable === true, '用户技能组必须可排序')
  const sortableTotal = data.groups.filter((g) => g.sortable).reduce((sum, g) => sum + g.count, 0)
  assert.equal(sortableTotal, data.count, '可排序总数应等于磁盘技能数')

  const stampRes = mockRes()
  registered[1].handler({ method: 'GET', socket: { remoteAddress: '127.0.0.1' } }, stampRes)
  assert.equal(stampRes.status, 200)
  const stampData = JSON.parse(Buffer.from(stampRes.body).toString('utf8'))
  assert.equal(stampData.ok, true)
  assert.equal(stampData.stamp, data.stamp, '两次取指纹必须一致')

  // 点「刷新」时也要让宿主丢掉技能缓存，斜杠菜单才会重取
  const refreshRes = mockRes()
  registered[2].handler({ method: 'POST', socket: { remoteAddress: '127.0.0.1' } }, refreshRes)
  assert.equal(refreshRes.status, 200)
  const refreshData = JSON.parse(Buffer.from(refreshRes.body).toString('utf8'))
  assert.equal(refreshData.ok, true)
  assert.ok(Array.isArray(refreshData.refresh), '必须返回刷新步骤')
  assert.ok(refreshData.refresh.length >= 1)
  // apply 执行成功会写就绪日志，是「插件真的挂上」的可查证据
  assert.equal(existsSync(join(homedir(), '.dsh', 'dsh-skill-order-ready.log')), true)
})

test('改名后让宿主技能缓存失效，斜杠菜单不用重启', () => {
  let invalidated = 0
  const events = []
  const steps = refreshSkillCatalog({
    skills: {
      invalidateCache() {
        invalidated += 1
      },
    },
    emit(event) {
      events.push(event)
    },
  })
  assert.equal(invalidated, 1, '必须调用 skillService.invalidateCache()')
  assert.ok(events.includes('commands/change'), '还要通知命令面板')
  assert.equal(steps[0], 'skills.invalidateCache')
  assert.equal(steps[1], 'commands/change')
})

test('宿主没挂 skills 服务时不抛错，只记 unavailable', () => {
  const events = []
  const steps = refreshSkillCatalog({
    emit(event) {
      events.push(event)
    },
  })
  assert.equal(steps[0], 'skills.unavailable')
  assert.ok(steps.includes('commands/change'))
  assert.ok(steps.some((s) => s.startsWith('agent-preset/selected')), '没有会话也要给出这一步')
})

test('ctx.skills 拿不到时退回 ctx.get("skills")', () => {
  let invalidated = 0
  const steps = refreshSkillCatalog({
    get(key) {
      return key === 'skills' ? { invalidateCache: () => (invalidated += 1) } : undefined
    },
    emit() {},
  })
  assert.equal(invalidated, 1)
  assert.equal(steps[0], 'skills.invalidateCache')
})

test('invalidateCache 抛错时不中断，改名结果照常返回', () => {
  const steps = refreshSkillCatalog({
    skills: {
      invalidateCache() {
        throw new Error('boom')
      },
    },
    emit() {},
  })
  assert.match(steps[0], /^skills\.invalidateCache failed: boom$/)
})

test('后台盯目录：第一次只记基线，指纹没变不吵宿主', async () => {
  let stamp = 'a'
  let refreshed = 0
  const watcher = createSkillWatcher({}, {
    everyMs: 0,
    stampOf: () => stamp,
    refresh: () => {
      refreshed += 1
    },
  })
  assert.equal(await watcher.tick(), false, '第一次只记基线')
  assert.equal(await watcher.tick(), false, '没变化不该刷新')
  assert.equal(refreshed, 0)
})

test('后台盯目录：技能目录一变就让宿主丢缓存', async () => {
  let stamp = 'a'
  const refreshed = []
  const watcher = createSkillWatcher({}, {
    everyMs: 0,
    stampOf: () => stamp,
    refresh: () => refreshed.push(stamp),
  })
  await watcher.tick()
  stamp = 'b'
  assert.equal(await watcher.tick(), true, '变化后应刷新一次')
  assert.deepEqual(refreshed, ['b'])
  assert.equal(await watcher.tick(), false, '同一指纹不重复刷新')
  stamp = 'c'
  assert.equal(await watcher.tick(), true)
  assert.deepEqual(refreshed, ['b', 'c'])
})

test('后台盯目录：目录读不到时不刷新也不崩', async () => {
  let boom = false
  let refreshed = 0
  const watcher = createSkillWatcher({}, {
    everyMs: 0,
    stampOf: () => {
      if (boom) throw new Error('ENOENT')
      return 'a'
    },
    refresh: () => {
      refreshed += 1
    },
  })
  await watcher.tick()
  boom = true
  assert.equal(await watcher.tick(), false)
  assert.equal(refreshed, 0)
})

test('后台盯目录：变化后顺带调一次新技能规范化', async () => {
  let stamp = 'a'
  let adopted = 0
  const watcher = createSkillWatcher({}, {
    everyMs: 0,
    stampOf: () => stamp,
    refresh: () => {},
    adopt: async () => {
      adopted += 1
    },
  })
  await watcher.tick()
  stamp = 'b'
  await watcher.tick()
  assert.equal(adopted, 1)
})

test('后台盯目录：start/stop 幂等，stop 后不再轮询', async () => {
  let stamps = 0
  const watcher = createSkillWatcher({}, {
    everyMs: 60000,
    stampOf: () => 'stamp-' + ++stamps,
    refresh: () => {},
  })
  watcher.start()
  watcher.start()
  watcher.stop()
  const after = stamps
  watcher.stop()
  assert.equal(stamps, after, 'stop 之后不应再有定时回调')
})

test('有会话时逐个广播 agent-preset/selected，界面才会重取技能目录', () => {
  const events = []
  const steps = refreshSkillCatalog({
    skills: { invalidateCache() {} },
    get(key) {
      if (key !== 'sessions') return undefined
      return {
        list: () => [
          { id: 'sess-a', header: { agentPreset: 'default' } },
          { id: 'sess-b', header: { agentPreset: 'writer' } },
          { header: { agentPreset: 'no-id-so-skip' } },
          { id: 'sess-c', header: {} },
        ],
      }
    },
    emit(event, ...args) {
      events.push([event, ...args])
    },
  })
  const preset = events.filter((e) => e[0] === 'agent-preset/selected')
  assert.equal(preset.length, 2, '只对带 id 和预设的会话广播')
  assert.deepEqual(preset[0], ['agent-preset/selected', 'sess-a', 'default'])
  assert.deepEqual(preset[1], ['agent-preset/selected', 'sess-b', 'writer'])
  assert.ok(events.some((e) => e[0] === 'commands/change'))
  assert.ok(steps.includes('agent-preset/selected x2'))
})

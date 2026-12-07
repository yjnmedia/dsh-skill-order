import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DESC_MAX, descWidth, setSkillDescription, shortenLocally } from '../lib/order.js'

function skillDir(text) {
  const root = mkdtempSync(join(tmpdir(), 'dso-desc-'))
  const dir = join(root, '01-demo')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), text, 'utf8')
  return { root, dir }
}

test('改简介只动 description 一行，name 与正文原样保留', () => {
  const { root, dir } = skillDir('---\nname: 01-demo\ndescription: 很长的老简介\n---\n\n正文保持\n')
  try {
    const result = setSkillDescription({ dir }, '新的短简介')
    assert.equal(result.ok, true)
    assert.equal(result.changed, true)
    assert.equal(result.description, '新的短简介')
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8')
    assert.match(text, /^description: 新的短简介$/m)
    assert.match(text, /^name: 01-demo$/m)
    assert.match(text, /正文保持/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('改简介把换行和连续空格收成一行，返回显示宽度', () => {
  const { root, dir } = skillDir('---\nname: 01-demo\ndescription: 老\n---\n\n')
  try {
    const result = setSkillDescription({ dir }, '  甲   乙\t丙  ')
    assert.equal(result.description, '甲 乙 丙')
    assert.equal(result.width, descWidth('甲 乙 丙'))
    assert.match(readFileSync(join(dir, 'SKILL.md'), 'utf8'), /^description: 甲 乙 丙$/m)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('改简介拒绝空值与缺目录', () => {
  const { root, dir } = skillDir('---\nname: 01-demo\ndescription: 老\n---\n\n')
  try {
    assert.throws(() => setSkillDescription({ dir }, '   '), /不能为空/)
    assert.throws(() => setSkillDescription({}, '新简介'), /技能信息不完整/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('本地兜底截断：不超过上限，去掉尾部标点并补省略号', () => {
  const long = '这是一个非常非常长的技能简介，用来测试截断逻辑，确保结果不会超过显示宽度上限。'
  const cut = shortenLocally(long)
  assert.ok(descWidth(cut) <= DESC_MAX, '截断后仍然超宽：' + descWidth(cut))
  assert.match(cut, /…$/)
  assert.doesNotMatch(cut, /[，。、；：]$/)

  const short = '审查一段改动'
  assert.equal(shortenLocally(short), short, '没超宽就原样返回')
  assert.equal(shortenLocally(''), '')
})

test('本地兜底在宽度上限刚好放得下时不算超宽', () => {
  const exact = 'a'.repeat(DESC_MAX)
  assert.equal(shortenLocally(exact), exact)
  const overByOne = 'a'.repeat(DESC_MAX) + 'b'
  const cut = shortenLocally(overByOne)
  assert.ok(descWidth(cut) <= DESC_MAX)
})

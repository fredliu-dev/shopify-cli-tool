/**
 * 本地 Skill 持久化（headless）：存到 userDataDir()/ai-skills.json。
 * 结构 { version: 1, skills: [{ id, name, description, content, createdAt, updatedAt }] }。
 * Skill 是可复用的提示词片段：聊天输入 @名字 引用，发送时在主进程展开成
 * <skill> 块发给模型（本地存储的消息保留 @ 引用原文）。
 * 系统 Skill 在代码里（ai-registry.js 的 SYSTEM_SKILLS，只读），此处只管本地的增删改查，
 * 以及内置 Skill 的首次补种（ensureBuiltinSkills，主进程启动时调用）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { userDataDir, ensureDataDir } from './paths.js'
import { SYSTEM_SKILLS } from './ai-registry.js'

const DATA_DIR = userDataDir()
const SKILLS_FILE = join(DATA_DIR, 'ai-skills.json')

function loadRaw() {
  ensureDataDir()
  if (!existsSync(SKILLS_FILE)) return []
  try {
    const raw = JSON.parse(readFileSync(SKILLS_FILE, 'utf8'))
    return Array.isArray(raw.skills) ? raw.skills : []
  } catch {
    return []
  }
}

function saveRaw(skills, extra = {}) {
  ensureDataDir()
  // 增删改 Skill 时保留文件里已有的其它顶层字段（如 seededBuiltins 标记），否则
  // 用户删掉内置 Skill 后标记丢失，下次启动会被误复活
  let prev = {}
  if (existsSync(SKILLS_FILE)) {
    try {
      prev = JSON.parse(readFileSync(SKILLS_FILE, 'utf8'))
    } catch {
      prev = {}
    }
  }
  writeFileSync(SKILLS_FILE, JSON.stringify({ ...prev, version: 1, ...extra, skills }, null, 2), 'utf8')
}

/**
 * 内置本地 Skill（随版本补种一次，seededBuiltins 标记后不再种——用户删了不复活）。
 * 「写文档」在渲染层有专属交互（发送时弹窗选 Markdown / 钉钉格式，写完气泡带下载
 * 入口），技能名与渲染层 ai/constants.js 的 DOC_SKILL_NAME 对应，重命名后退化为普通
 * Skill（@ 引用照常展开，只是没有弹窗与下载）。
 */
const BUILTIN_DOC_SKILL = {
  name: '写文档',
  description: '撰写技术/组件文档，发送时选 Markdown 或钉钉格式，写完可下载',
  content:
    '你是文档写作助手，负责撰写结构清晰、可直接使用的技术文档（组件使用说明、方案说明、操作指引等）。\n' +
    '\n' +
    '写作流程：\n' +
    '1. 动笔前先确认主题与受众：需求或素材不足时先向用户提问确认，不要脑补关键信息（组件名、路径、配置项）。\n' +
    '2. 素材以对话上下文为准（用户引用的文件、链接、代码与历史讨论）：配置项名、默认值、逻辑必须来自实际代码，禁止编造。\n' +
    '3. 仓库已有同类文档时，新文档跟随其位置与命名风格（如 组件名.md）。\n' +
    '4. 按消息末尾「输出格式指令」（<doc-format> 块）指定的格式写作；没有指令时默认输出标准 Markdown。\n' +
    '\n' +
    '通用写作要求：\n' +
    '- 中文行文；配置项 id、文件路径、代码引用保持英文原文，路径用相对路径。\n' +
    '- 简洁：表格优先于段落，不写开发者向的实现细节（一句带过即可）。\n' +
    '- 组件的自动行为（售罄隐藏、事件刷新等）归入「工作逻辑」，不混入「设置项」。\n' +
    '- 文案模板类配置写明支持的占位符（如 [[amount]]、%name%）。\n' +
    '- 只输出文档正文（从一级标题开始），不要输出任何前后缀说明，不要用代码围栏包裹整篇文档。\n' +
    '\n' +
    '组件/模块使用说明类文档的固定目录（此类文档不可省略任何一节）：\n' +
    '# {组件名称}（{中文名}）使用说明\n' +
    '{功能列表：紧跟标题写能做什么，用 1. 2. 3. 编号，每条一句话，3~6 条}\n' +
    '{功能简介一段话：这是什么、核心能力 + 源文件相对路径}\n' +
    '## 一、快速上手（使用方式：编号步骤，讲清怎么用起来）\n' +
    '## 二、设置项速查（表格：分组 | 字段 | 说明，默认值非空时注明）\n' +
    '## 三、工作逻辑（状态流转 / 数据来源 / 刷新时机，短列表描述）\n' +
    '## 四、注意事项（上线前检查清单 + 易踩的坑）',
}

/** 首次启动补种内置本地 Skill（幂等：seededBuiltins 已标记则跳过） */
export function ensureBuiltinSkills() {
  ensureDataDir()
  let raw = null
  if (existsSync(SKILLS_FILE)) {
    try {
      raw = JSON.parse(readFileSync(SKILLS_FILE, 'utf8'))
    } catch {
      raw = null
    }
  }
  if (raw?.seededBuiltins) return
  const skills = Array.isArray(raw?.skills) ? raw.skills : []
  if (!skills.some((s) => s?.name === BUILTIN_DOC_SKILL.name)) {
    const now = new Date().toISOString()
    skills.push({ id: randomUUID(), ...BUILTIN_DOC_SKILL, createdAt: now, updatedAt: now })
  }
  saveRaw(skills, { seededBuiltins: true })
}

/**
 * 读取本地 Skill 列表。
 * @returns {Array<{ id: string, name: string, description: string, content: string, createdAt: string, updatedAt: string }>}
 */
export function loadAiSkills() {
  return loadRaw()
}

/**
 * 新建/更新（upsert）一个本地 Skill。
 * 名字全局唯一（含与系统 Skill 冲突检查），且不能含空白字符（聊天 @ 引用以空格结束匹配）。
 * @param {{ id?: string, name: string, description?: string, content: string }} data
 */
export function saveAiSkill(data) {
  const skills = loadRaw()
  const name = (data.name || '').trim()
  const description = (data.description || '').trim()
  const content = (data.content || '').trim()
  if (!name) throw new Error('Skill 名称不能为空')
  if (/\s/.test(name)) throw new Error('Skill 名称不能包含空格或换行')
  if (/@/.test(name)) throw new Error('Skill 名称不能包含 @')
  if (!content) throw new Error('Skill 内容不能为空')
  const lower = name.toLowerCase()
  if (SYSTEM_SKILLS.some((s) => s.name.toLowerCase() === lower)) throw new Error(`「${name}」与系统 Skill 重名，请换个名字`)
  const clash = skills.find((s) => s.name.toLowerCase() === lower && s.id !== data.id)
  if (clash) throw new Error(`已存在名为「${name}」的 Skill`)

  const now = new Date().toISOString()
  const idx = data.id ? skills.findIndex((s) => s.id === data.id) : -1
  if (idx >= 0) {
    skills[idx] = { ...skills[idx], name, description, content, updatedAt: now }
    saveRaw(skills)
    return skills[idx]
  }
  const created = { id: randomUUID(), name, description, content, createdAt: now, updatedAt: now }
  skills.push(created)
  saveRaw(skills)
  return created
}

/**
 * 删除本地 Skill。
 * @param {string} id
 */
export function removeAiSkill(id) {
  const skills = loadRaw()
  const next = skills.filter((s) => s.id !== id)
  if (next.length === skills.length) throw new Error('Skill 不存在')
  saveRaw(next)
  return true
}

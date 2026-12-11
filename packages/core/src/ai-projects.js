/**
 * AI 开发项目持久化（headless）：存到 userDataDir()/ai-projects.json。
 * 实体 { id, name, repoPath, provider, model, systemPrompt,
 *        links: [{ id, type, name, url, createdAt }], createdAt, updatedAt }。
 * 聊天消息另存 ai-projects/<id>/messages.jsonl（见 ai-chat.js）。
 */
import { existsSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { userDataDir, ensureDataDir } from './paths.js'

const DATA_DIR = userDataDir()
const PROJECTS_FILE = join(DATA_DIR, 'ai-projects.json')

/** 链接类型白名单（IPC 校验用；中文名与配色在渲染层 ai/constants.js） */
export const AI_LINK_TYPES = ['design', 'prd', 'seo', 'tracking', 'release', 'test']

/** 允许通过 updateProject 修改的字段（links 只经 upsert/remove 专用入口变更） */
const PATCH_FIELDS = ['name', 'repoPath', 'provider', 'model', 'systemPrompt']

function loadRaw() {
  ensureDataDir()
  if (!existsSync(PROJECTS_FILE)) return []
  try {
    const raw = JSON.parse(readFileSync(PROJECTS_FILE, 'utf8'))
    return Array.isArray(raw.projects) ? raw.projects : []
  } catch {
    return []
  }
}

function saveRaw(projects) {
  ensureDataDir()
  writeFileSync(PROJECTS_FILE, JSON.stringify({ version: 1, projects }, null, 2), 'utf8')
}

/**
 * 读取全部项目（保持存储顺序；按 updatedAt 倒序展示由调用方做）。
 * @returns {Array}
 */
export function loadAiProjects() {
  return loadRaw()
}

/**
 * 新建项目。
 * @param {{ name: string, repoPath: string, provider: string, model?: string, systemPrompt?: string }} data
 */
export function createAiProject(data) {
  const projects = loadRaw()
  const now = new Date().toISOString()
  const created = {
    id: randomUUID(),
    name: (data.name || '').trim(),
    repoPath: (data.repoPath || '').trim(),
    provider: data.provider,
    model: (data.model || '').trim(),
    systemPrompt: data.systemPrompt || '',
    links: [],
    createdAt: now,
    updatedAt: now,
  }
  projects.push(created)
  saveRaw(projects)
  return created
}

/**
 * 更新项目（patch 字段白名单过滤）。
 * @param {string} id
 * @param {Record<string, any>} patch
 */
export function updateAiProject(id, patch) {
  const projects = loadRaw()
  const idx = projects.findIndex((p) => p.id === id)
  if (idx < 0) throw new Error('项目不存在')
  const next = { ...projects[idx] }
  for (const k of PATCH_FIELDS) {
    if (patch && k in patch) next[k] = patch[k]
  }
  next.updatedAt = new Date().toISOString()
  projects[idx] = next
  saveRaw(projects)
  return next
}

/** 仅刷新 updatedAt（消息落盘时调用，让项目列表「最近活跃」跟聊天同步）。 */
export function touchAiProject(id) {
  const projects = loadRaw()
  const idx = projects.findIndex((p) => p.id === id)
  if (idx < 0) return null
  projects[idx] = { ...projects[idx], updatedAt: new Date().toISOString() }
  saveRaw(projects)
  return projects[idx]
}

/**
 * 删除项目（连同 ai-projects/<id>/ 聊天消息目录）。
 * @param {string} id
 */
export function deleteAiProject(id) {
  const projects = loadRaw()
  const idx = projects.findIndex((p) => p.id === id)
  if (idx < 0) throw new Error('项目不存在')
  projects.splice(idx, 1)
  saveRaw(projects)
  try {
    rmSync(join(DATA_DIR, 'ai-projects', id), { recursive: true, force: true })
  } catch {
    /* 消息目录删除失败不阻塞项目删除 */
  }
}

function normalizeLink(link) {
  const url = (link.url || '').trim()
  if (!AI_LINK_TYPES.includes(link.type)) throw new Error('不支持的链接类型')
  if (!/^https?:\/\/.+/i.test(url)) throw new Error('链接地址需以 http(s):// 开头')
  const name = (link.name || '').trim()
  if (!name) throw new Error('链接名称不能为空')
  return { type: link.type, name, url }
}

/**
 * 新增/更新项目链接（link 无 id=新增，有 id=覆盖）。
 * @param {string} projectId
 * @param {{ id?: string, type: string, name: string, url: string }} link
 * @returns 更新后的完整项目
 */
export function upsertAiLink(projectId, link) {
  const norm = normalizeLink(link)
  const projects = loadRaw()
  const idx = projects.findIndex((p) => p.id === projectId)
  if (idx < 0) throw new Error('项目不存在')
  const links = [...(projects[idx].links || [])]
  if (link.id) {
    const i = links.findIndex((l) => l.id === link.id)
    if (i < 0) throw new Error('链接不存在')
    links[i] = { ...links[i], ...norm }
  } else {
    links.push({ id: randomUUID(), ...norm, createdAt: new Date().toISOString() })
  }
  projects[idx] = { ...projects[idx], links, updatedAt: new Date().toISOString() }
  saveRaw(projects)
  return projects[idx]
}

/**
 * 删除项目链接。
 * @param {string} projectId
 * @param {string} linkId
 * @returns 更新后的完整项目
 */
export function removeAiLink(projectId, linkId) {
  const projects = loadRaw()
  const idx = projects.findIndex((p) => p.id === projectId)
  if (idx < 0) throw new Error('项目不存在')
  const links = (projects[idx].links || []).filter((l) => l.id !== linkId)
  projects[idx] = { ...projects[idx], links, updatedAt: new Date().toISOString() }
  saveRaw(projects)
  return projects[idx]
}

/** 项目文件路径（供调试/提示使用） */
export function getAiProjectsFile() {
  return PROJECTS_FILE
}

// 项目文件扫描：跳过的目录（.开头隐藏目录 + 依赖/构建产物），聊天输 / 懒加载候选
const FILE_SCAN_IGNORE = new Set(['node_modules', 'dist', 'build', '.shopify', '.cache', '.venv', 'vendor'])
const FILE_SCAN_LIMIT = 3000

/**
 * 扫描项目仓库的文件列表（相对路径，posix 分隔），供聊天输入「/」下拉选择。
 * 只列文件名不读内容；目录遍历失败（无权限/已删除）静默跳过，上限 FILE_SCAN_LIMIT 条。
 * @param {string} projectId
 * @returns {string[]} 如 ['assets/theme.css', 'sections/header.liquid']
 */
export function listAiProjectFiles(projectId) {
  const projects = loadRaw()
  const p = projects.find((x) => x.id === projectId)
  if (!p) throw new Error('项目不存在')
  const out = []
  const walk = (dir, rel) => {
    if (out.length >= FILE_SCAN_LIMIT) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      if (out.length >= FILE_SCAN_LIMIT) return
      if (e.name.startsWith('.') || FILE_SCAN_IGNORE.has(e.name)) continue
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(join(dir, e.name), r)
      else if (e.isFile()) out.push(r)
    }
  }
  walk(p.repoPath, '')
  return out
}

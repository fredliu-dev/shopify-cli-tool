import { dialog, ipcMain, BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { statSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { readFileForModel } from '../ai-file-reader.js'

const load = () => import('@shopify-cli-tool/core')

// 链接类型 → 系统提示里的中文名（展示配色在渲染层 ai/constants.js）
const LINK_TYPE_LABELS = {
  design: '设计稿',
  prd: 'PRD 文档',
  seo: 'SEO 文档',
  tracking: '埋点文档',
  release: '上线时间文档',
  test: '测试文档',
}

// 发给模型的上下文上限：最近 N 条、单条内容超长截断（防超长历史打爆上下文与请求体）
const HISTORY_LIMIT = 30
const CONTENT_MAX = 8000

// 模块级活跃流式请求：runId → run（activeRun 恢复 / stopChat / 退出冲刷共用）
// run = { runId, projectId, provider, model, ac, content, startedAt, skills, done }
const activeRuns = new Map()

/** 广播到所有窗口（跳过已销毁的，同 crawler-runner 的推送方式） */
function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    win.webContents.send(channel, payload)
  }
}

/**
 * 文档输出格式指令（@写文档 引用时渲染层弹窗选择，随 sendChat 的 docFormat 传入）：
 * 组装请求时拼在展开后的最新一条用户消息尾部，模型按选定格式输出；落盘消息不带这段
 * 指令（同 @skill 展开的处理方式）。钉钉格式按 write-doc skill 规范（纯 - 列表、表格
 * 优先、固定目录 8 要素），可直接粘贴进钉钉在线文档。
 */
const DOC_FORMAT_DIRECTIVES = {
  md: '<doc-format name="markdown">\n本次输出标准 Markdown 文档：规范的标题层级（# → ## → ###）、列表、表格与带语言标注的代码块，结构完整、可直接保存为 .md 文件使用。\n</doc-format>',
  dingtalk:
    '<doc-format name="dingtalk">\n本次输出适配钉钉文档的 Markdown（用户会把全文直接粘贴进钉钉在线文档，须粘贴即用）：\n' +
    '- 列表一律用普通 `- ` 语法：禁止 GFM checkbox（- [ ] / - [x]，钉钉不识别），也禁止任何勾选感符号前缀（▢、☑、○、✅ 等）。\n' +
    '- 标题层级只用 # 与 ##（钉钉对更深层级渲染不佳），代码块非必要不用。\n' +
    '- 表格优先于段落；全文控制在 80 行以内，简洁精炼。\n' +
    '- 组件/模块使用说明类文档严格按固定目录 8 要素输出：标题、功能列表、文件路径、功能简介、快速上手、设置项速查表、工作逻辑、注意事项。\n' +
    '</doc-format>',
}

/** 组装 system 消息：项目路径 + 参考链接列表 + Skill 调度目录（默认启用） */
function buildSystemPrompt(project, skills) {
  const parts = [`你是「${project.name}」项目的开发助手，回答尽量具体、可落地。`]
  if (project.repoPath) parts.push(`项目本地路径：${project.repoPath}`)
  const links = project.links || []
  if (links.length) {
    parts.push(
      '项目参考文档链接（需要细节时可引用链接名，让用户自行打开查看）：\n' +
        links.map((l) => `- [${LINK_TYPE_LABELS[l.type] || l.type}] ${l.name}：${l.url}`).join('\n'),
    )
  }
  const skillSection = buildSkillSection(skills)
  if (skillSection) parts.push(skillSection)
  if (project.systemPrompt) parts.push(project.systemPrompt)
  return parts.join('\n\n')
}

// Skill 目录体积上限：单条最多带的字符 / 目录总字符（防 Skill 越攒越多撑爆上下文）
const SKILL_PROMPT_MAX = 2000
const SKILL_CATALOG_MAX = 8000

/**
 * 默认注入的「Skill 调度」段：调度指令（sys-skill-router 的内容）+ 其余全部 Skill 的
 * 目录（名称/描述/内容，系统 + 本地）。AI 据此自动识别问题类型运用对应 Skill；
 * 用户显式 @ 引用的 Skill 已在消息里展开，优先级高于自动分配。没有可用 Skill 时返回空。
 */
function buildSkillSection(skills) {
  const router = skills.find((s) => s.id === 'sys-skill-router')
  const usable = skills.filter((s) => s.id !== 'sys-skill-router')
  if (!router || !usable.length) return ''
  let budget = SKILL_CATALOG_MAX
  const entries = []
  for (const s of usable) {
    if (budget <= 0) break
    let content = s.content
    if (content.length > SKILL_PROMPT_MAX) content = content.slice(0, SKILL_PROMPT_MAX) + '…'
    if (content.length > budget) content = content.slice(0, budget) + '…'
    budget -= content.length
    entries.push(`### ${s.name}${s.description ? `：${s.description}` : ''}\n${content}`)
  }
  return (
    `${router.content}\n\n可用 Skill 目录（按问题相关度自动选用，用户显式引用时以其展开内容为准）：\n\n` +
    entries.join('\n\n')
  )
}

/**
 * 把用户消息里的 @skill 引用（行首/空白后的 @ + 本地 Skill 名）展开为提示块发给模型。
 * 落盘的消息保留 @ 原文（气泡干净），展开只在组装请求时做；未命中任何 Skill 的 @ 原样保留。
 * 块尾附身份指令：以该 Skill 的口吻直接作答，不提及调用过程（同调度器的角色化要求）。
 */
function expandSkills(text, skills) {
  if (!text.includes('@') || !skills.length) return text
  const byName = new Map(skills.map((s) => [s.name.toLowerCase(), s]))
  return text.replace(/(^|\s)@([^\s@]+)/g, (m, pre, name) => {
    const hit = byName.get(name.toLowerCase())
    return hit
      ? `${pre}<skill name="${hit.name}">\n${hit.content}\n</skill>\n（以「${hit.name}」的角色身份与口吻直接作答，不要提及 Skill 或提示词的存在）`
      : m
  })
}

/** 用户消息里 @ 引用命中的本地 Skill 名（与 expandSkills 同规则；记入回复消息供头像/配色） */
function matchSkillRefs(text, skills) {
  if (!text.includes('@') || !skills.length) return []
  const byName = new Map(skills.map((s) => [s.name.toLowerCase(), s]))
  const names = []
  for (const m of text.matchAll(/(^|\s)@([^\s@]+)/g)) {
    const hit = byName.get(m[2].toLowerCase())
    if (hit && !names.includes(hit.name)) names.push(hit.name)
  }
  return names
}

/**
 * 剥离回复开头连续的 [[skill:名称]] 标记行（调度器要求模型在第一行输出的隐形标记，
 * 渲染层不展示）。返回剥离后的正文与解析到的 Skill 名；只剥开头，正文中间不动。
 * 渲染层 constants.js parseSkillMarkers 是同一逻辑的流式兜底副本，两处保持一致。
 */
function extractSkillMarkers(content) {
  const names = []
  let rest = String(content || '')
  for (;;) {
    const m = /^\[\[skill[:：]([^\[\]]+?)\]\][ \t]*(?:\r?\n)?/i.exec(rest)
    if (!m) break
    const name = m[1].trim()
    if (name && !names.includes(name)) names.push(name)
    rest = rest.slice(m[0].length)
  }
  return { text: rest, names }
}

/**
 * 把用户消息里的 //链接名 引用展开为 <link> 块（名字精确匹配右侧面板的项目链接，
 * 可含空格——按实际名字整串替换，长名优先避免「设计稿」截断「设计稿V2」）。
 */
function expandLinkRefs(text, links) {
  if (!links.length || !text.includes('//')) return text
  let out = text
  for (const l of [...links].sort((a, b) => b.name.length - a.name.length)) {
    const token = `//${l.name}`
    if (!out.includes(token)) continue
    out = out.split(token).join(`<link name="${l.name}" type="${LINK_TYPE_LABELS[l.type] || l.type}">${l.url}</link>`)
  }
  return out
}

// 「/文件」引用展开的限制：仓库相对路径/本机附件各最多展开的文件数（单文件字符数
// 与二进制后缀在 ai-file-reader.js，读取按文件类型分派：文本原样、csv/xlsx 转表格、
// docx（钉钉文档导出）转 Markdown）
const FILE_REF_MAX = 3
const ATTACH_FILE_MAX = 3

/**
 * 把用户消息里的 /文件 引用展开为 <file> 块（读文件内容附给模型）。两类：
 * - 仓库相对路径：必须落在项目 repoPath 内（防路径逃逸）
 * - 本机绝对路径：仅展开消息 attachments 里登记过的（「选择文件」按钮选的），
 *   手输的绝对路径不展开（防任意路径注入）；超限/未命中原样保留。
 * 表格/文档解析是异步的（解析库懒加载），故整函数 async，调用处 await。
 */
async function expandFileRefs(text, repoPath, attachments = []) {
  if ((!repoPath && !attachments.length) || !/(^|\s)\//.test(text)) return text
  let usedRel = 0
  let usedAtt = 0
  let out = ''
  let last = 0
  const re = /(^|\s)\/([^\s]+)/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out += text.slice(last, m.index) + m[1]
    last = m.index + m[0].length
    const p = m[2] // 引用路径（不含触发的 /）
    let full = ''
    let isAtt = false
    if (p.includes('://')) {
      // URL 片段（如残缺链接）不当文件处理
    } else if (attachments.includes('/' + p) && usedAtt < ATTACH_FILE_MAX) {
      full = '/' + p
      isAtt = true
    } else if (repoPath && usedRel < FILE_REF_MAX) {
      const joined = join(repoPath, p)
      if (joined.startsWith(repoPath + sep)) full = joined // 越出仓库的不展开
    }
    let expanded = false
    if (full) {
      try {
        if (!statSync(full).isFile()) throw new Error('not file')
        const { text: body, note } = await readFileForModel(full, p)
        // note=不附内容的原因（二进制/读取失败），附在引用原文后面让模型知道为何缺失
        out += note ? `/${p}${note}` : `<file path="${p}">\n${body}\n</file>`
        expanded = true
      } catch {
        /* stat 失败（文件不存在等）：原样保留 */
      }
    }
    if (expanded) {
      if (isAtt) usedAtt += 1
      else usedRel += 1
    } else out += '/' + p
  }
  return out + text.slice(last)
}

// ── Figma 设计稿上下文：figd_ 令牌走 REST API 拉节点树，摘要后附给模型 ──
// 单条消息最多附的文件数 / 单文件摘要字符与节点数上限（防大文件打爆上下文）
const FIGMA_FILE_MAX = 2
const FIGMA_SUMMARY_MAX = 6000
const FIGMA_NODE_MAX = 300
const FIGMA_URL_RE = /https?:\/\/[^\s<>"']*figma\.com\/(?:file|design|proto)\/[A-Za-z0-9]+[^\s<>"']*/gi

/** 从 Figma URL 提取 { url, key, nodeId }（node-id=1-2 → API 的 1:2）；非 Figma 链接返回 null */
function parseFigmaUrl(url) {
  const m = /^(?:https?:)?\/\/(?:www\.)?figma\.com\/(?:file|design|proto)\/([A-Za-z0-9]+)/i.exec(url || '')
  if (!m) return null
  let nodeId = ''
  try {
    const q = new URL(url, 'https://figma.com').searchParams.get('node-id')
    if (q) nodeId = q.replace(/-/g, ':')
  } catch {
    /* URL 解析失败就按整文件拉 */
  }
  return { url, key: m[1], nodeId }
}

/** solid 填充 → '#rrggbb'（无填充/渐变返回空） */
function hexOf(fill) {
  if (!fill || fill.type !== 'SOLID' || !fill.color) return ''
  const { r, g, b } = fill.color
  return '#' + [r, g, b].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
}

/** 节点树 → 缩进文本摘要（类型 "名称" 宽x高 #hex；文本节点带内容与字号），预算内截断 */
function summarizeFigmaNode(node, state, depth = 0) {
  if (!node || state.count >= FIGMA_NODE_MAX || state.out.length > FIGMA_SUMMARY_MAX) return
  state.count += 1
  const parts = [node.type]
  if (node.name) parts.push(`"${node.name}"`)
  const bb = node.absoluteBoundingBox
  if (bb) parts.push(`${Math.round(bb.width)}x${Math.round(bb.height)}`)
  const color = hexOf((node.fills || []).find?.((f) => f.visible !== false))
  if (color) parts.push(color)
  if (node.type === 'TEXT' && node.characters) {
    parts.push(`文本「${node.characters.slice(0, 60)}」${node.style?.fontSize ? `${node.style.fontSize}px` : ''}`)
  }
  state.out.push('  '.repeat(depth) + '- ' + parts.join(' '))
  for (const child of node.children || []) {
    if (state.count >= FIGMA_NODE_MAX || state.out.length > FIGMA_SUMMARY_MAX) break
    summarizeFigmaNode(child, state, depth + 1)
  }
}

/** 拉取一个 Figma 文件/节点的结构摘要。失败不抛错，返回带原因的提示行（模型据此引导用户）。 */
async function fetchFigmaSummary(token, { key, nodeId }) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), 15000)
  try {
    const path = nodeId ? `/files/${key}/nodes?ids=${encodeURIComponent(nodeId)}` : `/files/${key}?depth=6`
    const res = await fetch('https://api.figma.com/v1' + path, {
      headers: { 'X-Figma-Token': token },
      signal: ac.signal,
    })
    if (!res.ok) {
      const why = res.status === 401 || res.status === 403 ? '令牌无效或无权访问该文件' : `HTTP ${res.status}`
      return `（设计稿拉取失败：${why}）`
    }
    const j = await res.json()
    const root = nodeId ? j.nodes?.[nodeId]?.document : j.document
    if (!root) return '（设计稿里找不到该节点，可能 node-id 有误）'
    const state = { count: 0, out: [] }
    summarizeFigmaNode(root, state)
    let text = state.out.join('\n')
    if (state.count >= FIGMA_NODE_MAX || state.out.length > FIGMA_SUMMARY_MAX) text += '\n…（节点过多已截断）'
    const meta = [j.name, j.lastModified && `最后修改 ${String(j.lastModified).slice(0, 10)}`].filter(Boolean)
    return `${meta.join(' · ')}\n${text}`
  } catch (err) {
    return `（设计稿拉取失败：${err?.name === 'AbortError' ? '15 秒超时' : '网络错误'}）`
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 扫描最新一条用户消息（已展开 //引用 后）里的 Figma 链接，逐个拉结构，
 * 拼成 <figma> 块追加给该消息。未绑定令牌时附引导提示，让模型引导用户去绑定。
 * @returns {Promise<string>} 追加内容（无 Figma 链接返回 ''）
 */
async function buildFigmaContext(token, expandedContent) {
  if (!expandedContent || !expandedContent.includes('figma.com')) return ''
  const seen = new Set()
  const targets = []
  for (const raw of expandedContent.match(FIGMA_URL_RE) || []) {
    const t = parseFigmaUrl(raw)
    if (!t) continue
    const id = `${t.key}#${t.nodeId}`
    if (seen.has(id)) continue
    seen.add(id)
    targets.push(t)
    if (targets.length >= FIGMA_FILE_MAX) break
  }
  if (!targets.length) return ''
  const blocks = []
  if (!token) {
    for (const t of targets) {
      blocks.push(`<figma url="${t.url}">（未绑定 Figma 访问令牌，无法读取设计稿；请引导用户在「AI 管理」弹窗绑定 Figma 令牌后重试）</figma>`)
    }
  } else {
    for (const t of targets) {
      blocks.push(`<figma url="${t.url}">\n${await fetchFigmaSummary(token, t)}\n</figma>`)
    }
  }
  return '\n\n' + blocks.join('\n\n') + '\n\n（以上 <figma> 块为系统自动拉取的设计稿结构，读取它回答设计相关问题）'
}

/** HTTP 非 2xx → 用户可读中文错误（解析 GLM 的 OpenAI 风格错误信封 { error: { message } }） */
async function httpError(res) {
  let detail = ''
  try {
    const text = await res.text()
    try {
      const j = JSON.parse(text)
      detail = j.error?.message || j.message || text
    } catch {
      detail = text
    }
  } catch {
    /* 响应体读不出时只报状态码 */
  }
  detail = String(detail || '').slice(0, 300)
  if (res.status === 401) return new Error(`API Key 无效或已过期，请重新绑定${detail ? `（${detail}）` : ''}`)
  if (res.status === 429) return new Error(`请求过于频繁或额度不足${detail ? `（${detail}）` : ''}`)
  return new Error(`AI 接口返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`)
}

function toUserError(err) {
  const msg = err?.message || String(err)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|timed? ?out/i.test(msg)) {
    return `网络请求失败，请检查网络或接口地址（${msg}）`
  }
  return msg
}

/** OpenAI 兼容的流式对话补全（GLM 走同一格式）：逐行解析 SSE，onDelta 逐段回调 */
async function streamChatCompletion(pc, messages, signal, onDelta) {
  const url = pc.baseUrl.replace(/\/+$/, '') + '/chat/completions'
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${pc.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: pc.model, messages, stream: true }),
    signal,
  })
  if (!res.ok) throw await httpError(res)
  const decoder = new TextDecoder()
  let buf = ''
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() // 末行可能被截断，留在缓冲区等下一个 chunk
    for (const line of lines) {
      const t = line.trim()
      if (!t.startsWith('data:')) continue // 空行 / event: 行 / 注释行
      const data = t.slice(5).trim()
      if (data === '[DONE]') return
      try {
        const j = JSON.parse(data)
        const delta = j.choices?.[0]?.delta?.content ?? ''
        if (delta) onDelta(delta)
      } catch {
        /* 单行解析失败（心跳/半行）跳过，不断流 */
      }
    }
  }
}

/** 流结束（正常/停止/失败）统一收尾：落盘（保部分内容）→ 移除 run → 广播 done/error */
function finishRun(core, run, { stopped, error }) {
  activeRuns.delete(run.runId)
  // 项目可能已在流式中被删除：先确认 meta 还在，避免重建已删的消息目录
  let exists = false
  try {
    exists = core.loadAiProjects().some((p) => p.id === run.projectId)
  } catch {
    exists = false
  }
  let message = null
  if (exists) {
    if (run.content || error) {
      // 剥掉回复开头的 [[skill:名]] 标记行，与显式 @ 引用命中的 Skill 合并去重后
      // 记入消息 skills（气泡左侧的 Skill 头像与着色依据；历史消息不依赖标记重解析）
      const { text, names } = extractSkillMarkers(run.content)
      const skills = [...(run.skills || [])]
      for (const n of names) if (!skills.includes(n)) skills.push(n)
      message = core.appendAiMessage(run.projectId, {
        role: 'assistant',
        content: text,
        provider: run.provider,
        model: run.model,
        stopped: !!stopped,
        error: error || null,
        ...(skills.length ? { skills } : {}),
        // 本次 run 是 @写文档 触发时带上所选格式：气泡据此渲染「下载文档」入口
        ...(run.docFormat ? { docFormat: run.docFormat } : {}),
      })
    }
    try {
      core.touchAiProject(run.projectId)
    } catch {
      /* 项目可能在流中被删 */
    }
  }
  if (error) broadcast('ai:chatError', { projectId: run.projectId, runId: run.runId, error, message })
  else broadcast('ai:chatDone', { projectId: run.projectId, runId: run.runId, message })
}

async function runStream(core, run, project) {
  try {
    const pc = core.getAiProviderConfig(run.provider)
    const payloadMessages = []
    const localSkills = core.loadAiSkills()
    const allSkills = [...core.SYSTEM_SKILLS, ...localSkills]
    const system = buildSystemPrompt(project, allSkills)
    if (system) payloadMessages.push({ role: 'system', content: system })
    // 刚落盘的用户消息是最后一条，取最近 HISTORY_LIMIT 条即含本次输入
    const { messages: history } = core.listAiMessages(project.id, { limit: HISTORY_LIMIT })
    const latest = history.length ? history[history.length - 1] : null
    const figmaToken = core.getFigmaToken()
    for (const m of history) {
      let content = m.content
      let cap = CONTENT_MAX
      if (m.role === 'user') {
        // 用户消息里的 @skill / //链接 / /文件 引用展开后再发给模型（落盘保留原文；
        // /文件 含仓库相对路径与 attachments 登记的本机绝对路径，历史每轮重新展开）
        content = expandSkills(content, localSkills)
        content = expandLinkRefs(content, project.links || [])
        content = await expandFileRefs(content, project.repoPath, m.attachments || [])
        // 最新一条：消息里的 Figma 链接（//设计稿 引用或裸链）拉取结构附加，上限放宽
        if (m === latest) {
          const figma = await buildFigmaContext(figmaToken, content)
          if (figma) {
            content += figma
            cap = 20000
          }
          // @写文档 发送时选定的输出格式指令（同 Figma 附加的处理方式：只发给模型不落盘）
          if (run.docFormat && DOC_FORMAT_DIRECTIVES[run.docFormat]) {
            content += '\n\n' + DOC_FORMAT_DIRECTIVES[run.docFormat]
            cap = 20000
          }
        }
      }
      payloadMessages.push({
        role: m.role,
        content: content.length > cap ? content.slice(0, cap) + '…（内容过长已截断）' : content,
      })
    }
    await streamChatCompletion({ ...pc, model: run.model || pc.model }, payloadMessages, run.ac.signal, (delta) => {
      run.content += delta
      broadcast('ai:chatDelta', { projectId: run.projectId, runId: run.runId, delta })
    })
    finishRun(core, run, { stopped: false, error: null })
  } catch (err) {
    // 用户点「停止」/退出冲刷触发的 abort：已收到的部分内容照常落盘，不算错误
    if (err?.name === 'AbortError') return finishRun(core, run, { stopped: true, error: null })
    finishRun(core, run, { stopped: false, error: toUserError(err) })
  }
}

/**
 * 中止所有活跃流式回复并等待落盘完成。
 * before-quit 用：直接退出会丢当前 run 未落盘的内容；abort 后 finishRun 同步写盘，等它完再退。
 * @returns {Promise<void>}
 */
export function stopAllAiRuns() {
  const runs = [...activeRuns.values()]
  if (!runs.length) return Promise.resolve()
  for (const r of runs) {
    try {
      r.ac.abort()
    } catch {
      /* 已结束 */
    }
  }
  return Promise.allSettled(runs.map((r) => r.done)).then(() => {})
}

/**
 * ai 域 IPC handlers：AI 提供商绑定 / AI 开发项目与链接 CRUD / 聊天消息分页 / GLM 流式对话。
 * 流式对话 sendChat 立即返回（后台跑流），增量经 ai:chatDelta/ai:chatDone/ai:chatError 推送，
 * 渲染层按 payload.projectId 过滤自己的项目（同 repos:depGraphProgress 按 dir 过滤）。
 */
export function registerAiIpc() {
  // 启动即补种内置本地 Skill（@写文档，seededBuiltins 标记后不再种）
  load().then((core) => {
    try {
      core.ensureBuiltinSkills()
    } catch {
      /* 种失败不阻塞启动，@ 下拉少一条而已 */
    }
  })

  ipcMain.handle('ai:getConfig', async () => {
    const core = await load()
    return { ok: true, data: core.loadAiConfig() }
  })

  ipcMain.handle('ai:saveProvider', async (_evt, opts) => {
    const core = await load()
    try {
      const { provider, apiKey, baseUrl, model } = opts || {}
      if (!core.PROVIDER_REGISTRY[provider]) return { ok: false, error: '不支持的 AI 提供商' }
      if (!apiKey || !apiKey.trim()) return { ok: false, error: 'API Key 不能为空' }
      core.saveAiProvider(provider, { apiKey, baseUrl, model })
      return { ok: true, data: core.loadAiConfig() }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:removeProvider', async (_evt, providerId) => {
    const core = await load()
    try {
      const using = core.loadAiProjects().filter((p) => p.provider === providerId)
      if (using.length) return { ok: false, error: `有 ${using.length} 个项目正在使用该 AI，请先在项目中换绑` }
      core.removeAiProvider(providerId)
      return { ok: true, data: core.loadAiConfig() }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  // 探活：用表单当前值（可测未保存的 key）发一条 max_tokens 极小的非流式请求
  ipcMain.handle('ai:testProvider', async (_evt, opts) => {
    try {
      const core = await load()
      const o = opts || {}
      const saved = core.getAiProviderConfig(o.provider)
      const pc = {
        apiKey: (o.apiKey || saved.apiKey || '').trim(),
        baseUrl: (o.baseUrl || saved.baseUrl || '').trim(),
        model: (o.model || saved.model || '').trim(),
      }
      if (!pc.apiKey) return { ok: false, error: '请先填写 API Key' }
      if (!/^https?:\/\//i.test(pc.baseUrl)) return { ok: false, error: '接口地址需以 http(s):// 开头' }
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), 30000)
      const started = Date.now()
      try {
        const res = await fetch(pc.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${pc.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: pc.model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 8, stream: false }),
          signal: ac.signal,
        })
        if (!res.ok) throw await httpError(res)
        await res.json()
      } finally {
        clearTimeout(timer)
      }
      return { ok: true, data: { model: pc.model, latencyMs: Date.now() - started } }
    } catch (err) {
      return {
        ok: false,
        error: err?.name === 'AbortError' ? '连接超时（30 秒），请检查网络或接口地址' : toUserError(err),
      }
    }
  })

  // Figma 访问令牌（AI 模块读设计稿用）：保存前先调 /v1/me 校验有效性；传空=解绑
  ipcMain.handle('ai:saveFigmaToken', async (_evt, token) => {
    const core = await load()
    try {
      const t = (token || '').trim()
      if (!t) {
        core.saveFigmaToken('')
        return { ok: true, data: { account: '' } }
      }
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), 15000)
      try {
        const res = await fetch('https://api.figma.com/v1/me', { headers: { 'X-Figma-Token': t }, signal: ac.signal })
        if (!res.ok) {
          const why = res.status === 401 || res.status === 403 ? '令牌无效或已失效，请到 Figma 重新生成' : `Figma 返回 HTTP ${res.status}`
          return { ok: false, error: why }
        }
        const me = await res.json()
        core.saveFigmaToken(t)
        return { ok: true, data: { account: me.email || me.handle || '' } }
      } finally {
        clearTimeout(timer)
      }
    } catch (err) {
      return {
        ok: false,
        error: err?.name === 'AbortError' ? '连接 Figma 超时（15 秒），请检查网络' : toUserError(err),
      }
    }
  })

  ipcMain.handle('ai:projects', async () => {
    const core = await load()
    const projects = [...core.loadAiProjects()].sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || ''),
    )
    return { ok: true, data: projects }
  })

  ipcMain.handle('ai:createProject', async (_evt, opts) => {
    const core = await load()
    try {
      const o = opts || {}
      if (!o.name || !o.name.trim()) return { ok: false, error: '请填写项目名称' }
      if (!o.repoPath || !o.repoPath.trim()) return { ok: false, error: '请选择本地项目文件夹' }
      if (!o.provider) return { ok: false, error: '请选择 AI' }
      const pc = core.getAiProviderConfig(o.provider)
      if (!pc.apiKey) return { ok: false, error: `AI「${pc.name}」尚未绑定 API Key，请先绑定` }
      const project = core.createAiProject({
        name: o.name,
        repoPath: o.repoPath,
        provider: o.provider,
        model: o.model || pc.model,
      })
      return { ok: true, data: project }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:updateProject', async (_evt, opts) => {
    const core = await load()
    try {
      return { ok: true, data: core.updateAiProject(opts?.id, opts?.patch || {}) }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:deleteProject', async (_evt, id) => {
    const core = await load()
    try {
      // 流式中的项目删除：先中止其 run（finishRun 检测项目已删会跳过落盘）
      for (const run of activeRuns.values()) {
        if (run.projectId === id) {
          try {
            run.ac.abort()
          } catch {
            /* 已结束 */
          }
        }
      }
      core.deleteAiProject(id)
      return { ok: true, data: {} }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:saveLink', async (_evt, opts) => {
    const core = await load()
    try {
      return { ok: true, data: core.upsertAiLink(opts?.projectId, opts?.link || {}) }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:removeLink', async (_evt, opts) => {
    const core = await load()
    try {
      return { ok: true, data: core.removeAiLink(opts?.projectId, opts?.linkId) }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:messages', async (_evt, opts) => {
    const core = await load()
    const o = opts || {}
    return { ok: true, data: core.listAiMessages(o.projectId, { beforeSeq: o.beforeSeq, limit: o.limit }) }
  })

  // 发消息：用户消息立即落盘并返回，AI 流式回复在后台跑、经 ai:chat* 事件推送
  ipcMain.handle('ai:sendChat', async (_evt, opts) => {
    const core = await load()
    try {
      const o = opts || {}
      const text = (o.content || '').trim()
      if (!text) return { ok: false, error: '消息内容不能为空' }
      const project = core.loadAiProjects().find((p) => p.id === o.projectId)
      if (!project) return { ok: false, error: '项目不存在' }
      const pc = core.getAiProviderConfig(project.provider)
      if (!pc.apiKey) return { ok: false, error: `AI「${pc.name}」尚未绑定 API Key，请先在绑定弹窗中配置` }
      for (const run of activeRuns.values()) {
        if (run.projectId === project.id) return { ok: false, error: 'AI 正在回复中，请稍候或点「停止」' }
      }
      // 「选择文件」按钮带上的本机文件（绝对路径白名单：必须真的出现在消息文本里，
      // 且文本里的 /路径 token 才会被展开；随消息落盘，每轮组装时重读文件）
      const attachments = Array.isArray(o.attachments)
        ? [...new Set(o.attachments)].filter((p) => typeof p === 'string' && p.startsWith('/') && text.includes(p)).slice(0, ATTACH_FILE_MAX)
        : []
      const userMsg = core.appendAiMessage(project.id, {
        role: 'user',
        content: text,
        ...(attachments.length ? { attachments } : {}),
        // @写文档 触发的消息带上所选格式（用户气泡显示格式 Tag；未知值忽略）
        ...(DOC_FORMAT_DIRECTIVES[o.docFormat] ? { docFormat: o.docFormat } : {}),
      })
      core.touchAiProject(project.id)
      // 显式 @ 引用命中的 Skill：随 run 落盘到回复消息（流式占位也立即显示对应头像）
      const skills = matchSkillRefs(text, core.loadAiSkills())
      const run = {
        runId: randomUUID(),
        projectId: project.id,
        provider: project.provider,
        model: project.model || pc.model,
        ac: new AbortController(),
        content: '',
        startedAt: Date.now(),
        skills,
        docFormat: DOC_FORMAT_DIRECTIVES[o.docFormat] ? o.docFormat : null,
      }
      activeRuns.set(run.runId, run)
      run.done = runStream(core, run, project)
      return { ok: true, data: { runId: run.runId, userMsg, skills } }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:stopChat', async (_evt, opts) => {
    const run = activeRuns.get(opts?.runId)
    if (!run) return { ok: false, error: '该次回复已结束' }
    run.ac.abort()
    return { ok: true, data: {} }
  })

  // ChatRoom 挂载时恢复进行中的流（流式中切走再切回，用主进程持有的全量 content 重建气泡）
  ipcMain.handle('ai:activeRun', async (_evt, opts) => {
    for (const run of activeRuns.values()) {
      if (run.projectId === opts?.projectId) {
        return {
          ok: true,
          data: {
            runId: run.runId,
            content: run.content,
            model: run.model,
            startedAt: run.startedAt,
            skills: run.skills || [],
          },
        }
      }
    }
    return { ok: true, data: null }
  })

  ipcMain.handle('ai:clearMessages', async (_evt, opts) => {
    const core = await load()
    const projectId = opts?.projectId
    for (const run of activeRuns.values()) {
      if (run.projectId === projectId) return { ok: false, error: 'AI 正在回复中，不能清空记录' }
    }
    core.clearAiMessages(projectId)
    return { ok: true, data: {} }
  })

  // 下载文档（docFormat 消息气泡的「下载文档」入口）：保存对话框选位置，写 .md 文件。
  // 默认文件名取正文第一个一级标题，无标题回落「AI 文档」；取消对话框不算错误。
  ipcMain.handle('ai:saveDoc', async (evt, opts) => {
    try {
      const content = typeof opts?.content === 'string' ? opts.content : ''
      if (!content.trim()) return { ok: false, error: '文档内容为空' }
      const heading = /^#\s+(.+)$/m.exec(content)?.[1] || ''
      const base =
        (heading || opts?.name || 'AI 文档').replace(/[\\/:*?"<>|#\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) ||
        'AI 文档'
      const parent = BrowserWindow.fromWebContents(evt.sender)
      const res = await dialog.showSaveDialog(parent, {
        title: '保存文档',
        defaultPath: `${base}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (res.canceled || !res.filePath) return { ok: true, data: { canceled: true } }
      writeFileSync(res.filePath, content, 'utf8')
      return { ok: true, data: { path: res.filePath } }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  // Skill：系统（代码内置，只读）+ 本地（ai-skills.json，可增删改查）。
  // 聊天 @ 下拉只引用本地 Skill；@ 展开发生在发消息组装请求时（见 expandSkills）。
  ipcMain.handle('ai:getSkills', async () => {
    const core = await load()
    return { ok: true, data: { system: core.SYSTEM_SKILLS, local: core.loadAiSkills() } }
  })

  // 保存/删除成功后广播最新本地列表：聊天输入框的 @ 下拉与引用高亮同步刷新
  ipcMain.handle('ai:saveSkill', async (_evt, opts) => {
    const core = await load()
    try {
      core.saveAiSkill(opts || {})
      const local = core.loadAiSkills()
      broadcast('ai:skillsChanged', { local })
      return { ok: true, data: { system: core.SYSTEM_SKILLS, local } }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('ai:removeSkill', async (_evt, id) => {
    const core = await load()
    try {
      core.removeAiSkill(id)
      const local = core.loadAiSkills()
      broadcast('ai:skillsChanged', { local })
      return { ok: true, data: { system: core.SYSTEM_SKILLS, local } }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  // 项目仓库文件列表（相对路径），聊天输入「/」引用文件用；首次触发时才拉（懒加载）
  ipcMain.handle('ai:projectFiles', async (_evt, opts) => {
    const core = await load()
    try {
      return { ok: true, data: core.listAiProjectFiles(opts?.projectId) }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  // 系统文件选择框（多选）：选中的本机文件以 /绝对路径 引用插入聊天输入框，
  // 随消息 attachments 白名单落盘、组装请求时展开文件内容（仓库外的本机文件入口）
  ipcMain.handle('ai:pickFile', async () => {
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] })
      return { ok: true, data: canceled ? [] : filePaths }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
}

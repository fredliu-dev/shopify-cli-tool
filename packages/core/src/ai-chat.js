/**
 * AI 聊天消息持久化（headless）：每项目一个 userDataDir()/ai-projects/<id>/messages.jsonl，
 * 一行一条 JSON（append-only，流式完成后只追加不重写）。逐行解析、坏行跳过，
 * 单条损坏或崩溃残留的半行不会丢整个文件；seq 项目内单调递增，
 * 支持 { beforeSeq, limit } 向上分页（聊天室虚拟列表加载更早消息）。
 */
import { existsSync, readFileSync, appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { userDataDir } from './paths.js'

const CHAT_ROOT = join(userDataDir(), 'ai-projects')

/** 每项目消息目录 */
export function aiChatDir(projectId) {
  return join(CHAT_ROOT, projectId)
}

function chatFile(projectId) {
  return join(aiChatDir(projectId), 'messages.jsonl')
}

function readAllMessages(projectId) {
  const file = chatFile(projectId)
  if (!existsSync(file)) return []
  let raw = ''
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const messages = []
  for (const line of raw.split('\n')) {
    const t = line.trim()
    if (!t) continue
    try {
      const msg = JSON.parse(t)
      if (msg && typeof msg === 'object' && typeof msg.seq === 'number') messages.push(msg)
    } catch {
      /* 崩溃残留的半行等坏行跳过 */
    }
  }
  return messages
}

/**
 * 追加一条消息（自动补 seq/id/createdAt）。
 * @param {string} projectId
 * @param {{ role: 'user'|'assistant', content: string, provider?: string, model?: string, stopped?: boolean, error?: string|null, skills?: string[], attachments?: string[], docFormat?: string }} partial
 * @returns 追加后的完整消息
 */
export function appendAiMessage(projectId, partial) {
  const dir = aiChatDir(projectId)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  // seq 取当前最大值 +1：桌面规模下整读可接受，换取 append-only 的简单可靠
  const nextSeq = readAllMessages(projectId).reduce((m, x) => Math.max(m, x.seq), 0) + 1
  const msg = {
    seq: nextSeq,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    ...partial,
  }
  appendFileSync(chatFile(projectId), JSON.stringify(msg) + '\n', 'utf8')
  return msg
}

/**
 * 分页读取消息：默认取最新 limit 条；给 beforeSeq 时取 seq 严格小于它的最近 limit 条。
 * 返回按 seq 升序 + hasMore（虚拟列表向上翻页用）。
 * @param {string} projectId
 * @param {{ beforeSeq?: number, limit?: number }} opts
 * @returns {{ messages: Array, hasMore: boolean }}
 */
export function listAiMessages(projectId, { beforeSeq, limit = 50 } = {}) {
  const size = Math.max(1, Math.min(200, Number(limit) || 50))
  const all = readAllMessages(projectId)
  const filtered = typeof beforeSeq === 'number' ? all.filter((m) => m.seq < beforeSeq) : all
  const page = filtered.slice(Math.max(0, filtered.length - size))
  return { messages: page, hasMore: filtered.length > page.length }
}

/** 清空项目消息（保留目录）。 */
export function clearAiMessages(projectId) {
  try {
    writeFileSync(chatFile(projectId), '', 'utf8')
  } catch {
    /* 目录/文件不存在时视为已清空 */
  }
}

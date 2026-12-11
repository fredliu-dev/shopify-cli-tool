// 聊天输入区：上方一行「链接」入口（弹出新增链接弹窗，保存后显示在右侧面板），
// 下方大号 TextArea + 发送/停止。Enter 发送 / Shift+Enter 换行；中文输入法组合期
// （isComposing）的 Enter 不发送。发送失败时保留原文（onSend 返回 false 不清空）。
//
// 三种引用触发，交互完全一致（↑↓ 选择、Enter/点击确认、输入空格/换行结束匹配）：
//   @   本地 Skill（Skill 管理弹窗增删改查）
//   /   本地项目文件（主进程按 repoPath 扫描，首次触发才拉列表）
//   //  右侧项目链接
// 选中插入「触发符+名称 」。输入框特定样式：TextArea 文字透明 + 同排版 overlay 叠在
// 下面，把已识别的引用（@ Skill / / 文件 / // 链接）染成对应颜色（.ai-ref-chip）。
// 发送时主进程把引用展开（skill 内容 / 文件内容 / 链接地址）发给模型，落盘保留原文。
//
// 「写文档」Skill 特例：发送（Enter / 按钮）时若消息引用了它，先弹 DocFormatModal 选
// 输出格式（Markdown / 钉钉），取消不发送（原文保留），选完带 docFormat 发送；主进程
// 按格式追加 <doc-format> 指令，回复落盘带 docFormat、气泡渲染「下载文档」入口。
import { useEffect, useMemo, useRef, useState } from 'react'
import { App, Button, Input, Tooltip } from 'antd'
import { LinkOutlined, PaperClipOutlined, SendOutlined, StopOutlined } from '@ant-design/icons'
import { DOC_SKILL_NAME, linkTypeOf } from './constants.js'
import DocFormatModal from './DocFormatModal.jsx'

/**
 * 检测光标前是否处于引用输入态。触发符（@、/、//）必须在行首或空白后
 * （词中间的 / 与 https:// 里的 // 不会触发）；触发符到光标间出现空白即视为已结束。
 * 多个候选时取离光标最近的一个。
 * @returns {{ start: number, caret: number, trig: '@' | '/' | '//', query: string } | null}
 */
function detectTrigger(text, caret) {
  const before = text.slice(0, caret)
  let hit = null
  const re = /(^|\s)(\/\/|@|\/)/g
  let m
  while ((m = re.exec(before))) {
    const start = m.index + m[1].length
    const query = before.slice(start + m[2].length)
    if (/\s/.test(query)) continue
    hit = { start, caret, trig: m[2], query }
  }
  return hit
}

/**
 * 把输入文本按引用切成段（overlay 高亮用）：已识别的引用给 kind，其余原样。
 * kind 判定与主进程展开规则一致（@ 大小写不敏感、/ 精确路径（仓库文件或「选择文件」
 * 选的本机绝对路径）、// 精确链接名）。
 */
function tokenizeRefs(text, sets) {
  const parts = []
  const re = /(^|\s)(\/\/[^\s]+|@[^\s@]+|\/[^\s]+)/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    const start = m.index + m[1].length
    if (start > last) parts.push({ text: text.slice(last, start) })
    const token = m[2]
    let kind = null
    if (token.startsWith('//')) kind = sets.links.has(token.slice(2)) ? 'link' : null
    else if (token[0] === '@') kind = sets.skills.has(token.slice(1).toLowerCase()) ? 'skill' : null
    else kind = sets.files.has(token.slice(1)) || sets.picked.has(token) ? 'file' : null
    parts.push({ text: token, kind })
    last = start + token.length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

export default function Composer({ projectId, links = [], streaming, disabled, onSend, onStop, onAddLink }) {
  const { message } = App.useApp()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [localSkills, setLocalSkills] = useState([]) // 本地 Skill（@ 下拉数据源）
  const [files, setFiles] = useState(null) // 项目文件列表（null=未加载，首次输 / 才拉）
  const [filesLoading, setFilesLoading] = useState(false)
  const [mention, setMention] = useState(null) // { start, caret, trig, query, activeIdx } | null
  const [fmtOpen, setFmtOpen] = useState(false) // 「写文档」发送前的格式选择弹窗
  const [picked, setPicked] = useState([]) // 「选择文件」选的本机绝对路径（胶囊高亮 + 发送白名单）
  const dismissedAt = useRef(-1) // Escape 关掉的位置：同一触发符起点不再自动重开
  const taRef = useRef(null) // antd TextArea，原生节点在 .resizableTextArea.textArea
  const overlayRef = useRef(null) // 高亮叠层，滚动时与 textarea 同步
  const filesState = useRef('idle') // 文件列表加载去重（idle/loading/done）

  useEffect(() => {
    ;(async () => {
      const res = await window.api.ai.getSkills()
      if (res.ok) setLocalSkills(res.data.local || [])
    })()
    // Skill 管理弹窗挂在 App 层、与本组件互不感知：主进程在改动后广播最新列表，
    // 订阅刷新 @ 下拉数据源与 overlay 高亮用的名称集合（已输入的旧 @ 引用会自然失去高亮）
    return window.api.ai.onSkillsChanged((p) => setLocalSkills(p.local || []))
  }, [])

  // 切换项目后文件缓存作废（技能/链接由全局或上层 state 自然刷新）
  useEffect(() => {
    setFiles(null)
    filesState.current = 'idle'
  }, [projectId])

  const loadFiles = async () => {
    if (filesState.current !== 'idle' || !projectId) return
    filesState.current = 'loading'
    setFilesLoading(true)
    const res = await window.api.ai.projectFiles({ projectId })
    filesState.current = 'done'
    setFilesLoading(false)
    setFiles(res.ok ? res.data || [] : [])
  }

  // 各触发符的候选与模糊匹配（大小写不敏感包含即命中；无数据源的触发不弹下拉）
  const filtered = useMemo(() => {
    if (!mention) return []
    const q = mention.query.toLowerCase()
    if (mention.trig === '@') {
      if (!localSkills.length) return []
      return localSkills.filter(
        (s) => !q || s.name.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q),
      )
    }
    if (mention.trig === '//') {
      if (!links.length) return []
      return links.filter(
        (l) => !q || l.name.toLowerCase().includes(q) || (linkTypeOf(l.type).label || '').toLowerCase().includes(q),
      )
    }
    if (!files?.length) return []
    return files.filter((p) => !q || p.toLowerCase().includes(q))
  }, [mention, localSkills, links, files])

  // 下拉条目统一结构：insert=选中后插入的文本，kind 决定名称配色
  const items = useMemo(
    () =>
      filtered.map((s) =>
        mention.trig === '@'
          ? { key: s.id, insert: `@${s.name} `, label: `@${s.name}`, desc: s.description, kind: 'skill' }
          : mention.trig === '//'
            ? { key: s.id, insert: `//${s.name} `, label: `//${s.name}`, desc: linkTypeOf(s.type).label, kind: 'link' }
            : { key: s, insert: `/${s} `, label: `/${s}`, desc: '', kind: 'file' },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, mention?.trig],
  )

  const mentionLoading = mention?.trig === '/' && filesLoading
  const mentionOpen = !!mention && (items.length > 0 || mentionLoading)
  const activeIdx = mentionOpen ? Math.min(mention.activeIdx, Math.max(0, items.length - 1)) : -1

  const send = async (docFormat) => {
    const t = text.trim()
    if (!t || streaming || disabled || sending) return
    setSending(true)
    // 「选择文件」带上的本机文件：只有真的出现在消息文本里的才随消息发送（白名单）
    const attachments = picked.filter((p) => t.includes(p))
    const ok = await onSend(t, docFormat, attachments)
    setSending(false)
    if (ok) {
      setText('')
      setMention(null)
      setPicked([])
    }
  }

  // 「选择文件」：系统文件选择框（多选），选中后以 /绝对路径 引用追加到输入框末尾
  const pickFiles = async () => {
    const res = await window.api.ai.pickFile()
    if (!res.ok) return message.error(res.error || '选择文件失败')
    const paths = res.data || []
    if (!paths.length) return
    const fresh = paths.filter((p) => !picked.includes(p) && !text.includes(p))
    const room = Math.max(0, 3 - picked.length)
    if (fresh.length > room) message.warning(`单条消息最多带 3 个本机文件，已添加前 ${room} 个`)
    const add = fresh.slice(0, room)
    if (!add.length) return
    setPicked([...picked, ...add])
    const base = text && !/\s$/.test(text) ? `${text} ` : text
    const appended = add.map((p) => `${p} `).join('')
    setText(base + appended)
    const caret = (base + appended).length
    requestAnimationFrame(() => {
      const ta = taRef.current?.resizableTextArea?.textArea
      ta?.focus()
      ta?.setSelectionRange(caret, caret)
    })
  }

  // 发送入口：流式中/禁用时一律不发；引用了「写文档」Skill 时先弹格式选择（取消
  // 不发），其余直接发送
  const trySend = () => {
    if (!text.trim() || streaming || disabled || sending) return
    if (docSkillHit) setFmtOpen(true)
    else send()
  }

  const onChange = (e) => {
    const v = e.target.value
    setText(v)
    const caret = e.target.selectionStart ?? v.length
    const m = detectTrigger(v, caret)
    if (m && m.start === dismissedAt.current) return // 被 Escape 关掉的同一位置不重开
    if (m?.start !== dismissedAt.current) dismissedAt.current = -1
    setMention(m ? { ...m, activeIdx: 0 } : null)
    if (m?.trig === '/') loadFiles() // 文件列表懒加载：首次输 / 才扫仓库
  }

  const selectItem = (item) => {
    if (!mention || !item) return
    const next = text.slice(0, mention.start) + item.insert + text.slice(mention.caret)
    setText(next)
    setMention(null)
    // 光标移到插入内容之后继续输入
    const pos = mention.start + item.insert.length
    requestAnimationFrame(() => {
      const ta = taRef.current?.resizableTextArea?.textArea
      ta?.focus()
      ta?.setSelectionRange(pos, pos)
    })
  }

  const onKeyDown = (e) => {
    if (!mentionOpen || !items.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault() // 阻止光标移动，只切换高亮项（循环滚动）
      const len = items.length
      const idx = e.key === 'ArrowDown' ? (activeIdx + 1) % len : (activeIdx - 1 + len) % len
      setMention((m) => (m ? { ...m, activeIdx: idx } : m))
    } else if (e.key === 'Escape') {
      e.preventDefault()
      dismissedAt.current = mention.start
      setMention(null)
    }
  }

  // overlay 高亮：与主进程展开一致的识别规则（未识别的触发文本不高亮）
  const refSets = useMemo(
    () => ({
      skills: new Set(localSkills.map((s) => s.name.toLowerCase())),
      files: new Set(files || []),
      links: new Set(links.map((l) => l.name)),
      picked: new Set(picked), // 「选择文件」的本机绝对路径（token 整串含前导 /）
    }),
    [localSkills, files, links, picked],
  )
  const segments = useMemo(() => (text ? tokenizeRefs(text, refSets) : []), [text, refSets])

  // 消息里是否引用了「写文档」Skill（与 overlay 高亮同一套识别，未命中高亮就不拦截）
  const docSkillHit = useMemo(
    () =>
      segments.some((s) => s.kind === 'skill' && s.text.slice(1).toLowerCase() === DOC_SKILL_NAME.toLowerCase()),
    [segments],
  )

  const refHints = [localSkills.length > 0 && '@ Skill', !!projectId && '/ 文件', links.length > 0 && '// 链接']
    .filter(Boolean)
    .join('、')

  return (
    <div
      style={{
        flexShrink: 0,
        padding: '10px 20px 14px',
        borderTop: '1px solid rgba(255,255,255,0.075)',
        background: 'rgba(16,16,19,0.6)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <Tooltip title="设计稿 / PRD 等项目文档链接，保存后显示在右侧并发给 AI 作为参考">
          <Button size="small" icon={<LinkOutlined />} onClick={onAddLink}>
            添加链接
          </Button>
        </Tooltip>
        <Button size="small" icon={<PaperClipOutlined />} onClick={pickFiles} disabled={disabled}>
          选择文件
        </Button>
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.32)' }}>
          本机文件随消息发给 AI 作为上下文（最多 3 个）
        </span>
        {refHints && (
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.32)' }}>输入 {refHints} 引用</span>
        )}
      </div>
      <div style={{ position: 'relative', display: 'flex', gap: 10, alignItems: 'flex-end' }}>
        {/* 引用下拉：贴输入框上方（容器 relative），样式在 constants 的 .ai-mention */}
        {mentionOpen && (
          <div className="ai-mention">
            {items.map((it, i) => (
              <div
                key={it.key}
                className={`ai-mention-item${i === activeIdx ? ' is-active' : ''}`}
                onClick={() => selectItem(it)}
                onMouseEnter={() => setMention((m) => (m ? { ...m, activeIdx: i } : m))}
              >
                <span className={`ai-mention-name is-${it.kind}`}>{it.label}</span>
                {it.desc && <span className="ai-mention-desc">{it.desc}</span>}
              </div>
            ))}
            {mentionLoading && (
              <div style={{ padding: '8px 12px', fontSize: 12, color: 'rgba(255,255,255,0.4)' }}>
                正在扫描项目文件…
              </div>
            )}
            <div className="ai-mention-hint">↑↓ 选择 · Enter 确认 · 输入空格结束</div>
          </div>
        )}
        {/* 特定样式：TextArea 文字透明，同排版 overlay 叠在下面渲染真实文本并把
            已识别引用染色；两者 fontSize/padding/lineHeight/换行策略必须完全一致 */}
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <div ref={overlayRef} className="ai-input-overlay" aria-hidden>
            {segments.map((s, i) =>
              s.kind ? (
                <span key={i} className={`ai-ref-chip is-${s.kind}`}>
                  {s.text}
                </span>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </div>
          <Input.TextArea
            ref={taRef}
            value={text}
            onChange={onChange}
            onKeyDown={onKeyDown}
            onScroll={(e) => {
              if (overlayRef.current) overlayRef.current.scrollTop = e.target.scrollTop
            }}
            onPressEnter={(e) => {
              // 下拉开着时 Enter 是「确认选择」，不发送消息
              if (mentionOpen && items.length) {
                e.preventDefault()
                selectItem(items[activeIdx])
                return
              }
              if (e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              trySend()
            }}
            autoSize={{ minRows: 3, maxRows: 10 }}
            placeholder="输入消息，Enter 发送 / Shift+Enter 换行"
            disabled={disabled}
            style={{
              fontSize: 14,
              lineHeight: '22px',
              borderRadius: 10,
              padding: '9px 12px',
              background: 'transparent',
              color: 'transparent',
              caretColor: '#fff',
              position: 'relative',
              zIndex: 1,
              overflowWrap: 'break-word',
            }}
          />
        </div>
        {streaming ? (
          <Tooltip title="停止生成（已生成的部分会保留）">
            <Button danger icon={<StopOutlined />} onClick={onStop}>
              停止
            </Button>
          </Tooltip>
        ) : (
          <Button
            type="primary"
            icon={<SendOutlined />}
            loading={sending}
            disabled={disabled || !text.trim()}
            onClick={trySend}
          >
            发送
          </Button>
        )}
      </div>

      {/* 「写文档」格式选择：取消不发（原文保留），选完带格式发送 */}
      <DocFormatModal
        open={fmtOpen}
        onChoose={(fmt) => {
          setFmtOpen(false)
          send(fmt)
        }}
        onCancel={() => setFmtOpen(false)}
      />
    </div>
  )
}

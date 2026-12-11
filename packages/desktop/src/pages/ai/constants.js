// AI 开发页共用常量与样式：链接类型（展示名/配色，IPC 白名单在 core ai-projects.js 的
// AI_LINK_TYPES，两边值须一一对应）、卡片取色、时间格式化、页面级全局 CSS。

/** 链接类型（下拉/Tag 配色单一来源） */
export const LINK_TYPES = [
  { value: 'design', label: '设计稿', color: 'purple' },
  { value: 'prd', label: 'PRD 文档', color: 'blue' },
  { value: 'seo', label: 'SEO 文档', color: 'green' },
  { value: 'tracking', label: '埋点文档', color: 'gold' },
  { value: 'release', label: '上线时间文档', color: 'cyan' },
  { value: 'test', label: '测试文档', color: 'magenta' },
]

/**
 * 「写文档」Skill：core ai-skills.js 的 ensureBuiltinSkills 首次补种的内置本地 Skill。
 * Composer 检测到消息里 @ 引用了它时，发送前弹窗选输出格式（DocFormatModal）；
 * 主进程按所选格式追加 <doc-format> 指令，回复消息落盘带 docFormat，气泡渲染下载入口。
 */
export const DOC_SKILL_NAME = '写文档'

/** 文档输出格式 → 展示名（弹窗选项 / 气泡 Tag） */
export const DOC_FORMAT_LABELS = { md: 'Markdown', dingtalk: '钉钉文档' }

/** 按类型值取展示配置（未知类型兜底原值展示） */
export const linkTypeOf = (value) =>
  LINK_TYPES.find((t) => t.value === value) || { value, label: value, color: 'default' }

/** Skill 名 → 稳定色相（0-359）：每个 Skill 一套专属颜色（头像 / 气泡着色可区分） */
export const skillHue = (name) =>
  [...String(name || '')].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 7)

/** Skill 头像配色（聊天叠放头像与 Skill 管理弹窗的本地列表共用同一来源） */
export const skillAvatarColors = (name) => {
  const h = skillHue(name)
  return {
    background: `linear-gradient(180deg, hsla(${h},75%,55%,0.42), hsla(${h},75%,55%,0.16))`,
    color: `hsl(${h},85%,74%)`,
    boxShadow: `inset 0 0 0 1px hsla(${h},75%,60%,0.38)`,
  }
}

const SKILL_MARKER_RE = /^\[\[skill[:：]([^\[\]]+?)\]\][ \t]*(?:\r?\n)?/i
/**
 * 剥离回复开头连续的 [[skill:名称]] 标记行（调度器让模型输出的隐形标记：不进正文展示，
 * 只用来取 Skill 头像/配色）。落盘前主进程（ipc/ai.js extractSkillMarkers）已剥过并记到
 * 消息 skills 字段，这里是流式期间的兜底——两处逻辑保持一致。返回 { text, skills }。
 */
export function parseSkillMarkers(content) {
  const skills = []
  let rest = String(content || '')
  for (;;) {
    const m = SKILL_MARKER_RE.exec(rest)
    if (!m) break
    const name = m[1].trim()
    if (name && !skills.includes(name)) skills.push(name)
    rest = rest.slice(m[0].length)
  }
  return { text: rest, skills }
}

// 项目卡左侧 chip 的取色板（Apple 暗色系统色；按 id 哈希稳定取一个，同 crawler ProjectList）
const CHIP_COLORS = ['#0a84ff', '#bf5af2', '#30d158', '#ff9f0a', '#64d2ff', '#ff375f', '#5e5ce6', '#63e6e2']
export const chipColorOf = (id) =>
  CHIP_COLORS[[...(id || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % CHIP_COLORS.length]

/** 'YYYY-MM-DD HH:mm'（本地时区，列表卡片用） */
export const fmtTime = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 页面级全局样式（index.jsx 注入一次，作用域限 .ai-root）：细滚动条 + 橘色选中 +
 * 流式光标（贴最后一个内容块行尾的 ::after）+ markdown 气泡排版（antd Reset 已清空
 * 默认样式，这里补最小排版；代码块底色由 highlight.js github-dark 主题接管）。
 */
export const GLOBAL_CSS = `
.ai-root { -webkit-font-smoothing: antialiased }
.ai-root ::selection { background: rgba(255,159,10,0.3) }
.ai-root ::-webkit-scrollbar { width: 8px; height: 8px }
.ai-root ::-webkit-scrollbar-track { background: transparent }
.ai-root ::-webkit-scrollbar-thumb {
  background: rgba(255,255,255,0.12); border-radius: 8px;
  border: 2px solid transparent; background-clip: padding-box;
}
.ai-root ::-webkit-scrollbar-thumb:hover { background-color: rgba(255,255,255,0.22) }
.ai-root ::-webkit-scrollbar-corner { background: transparent }
@keyframes ai-blink { 50% { opacity: 0 } }
@keyframes ai-dot-bounce {
  0%, 80%, 100% { transform: translateY(0); opacity: 0.35 }
  40% { transform: translateY(-5px); opacity: 1 }
}
/* 三点弹跳 loading（TypingDots 组件）：聊天记录加载中 / AI 流式尚未吐出首字 */
.ai-typing { display: inline-flex; align-items: flex-end; gap: 5px; height: 16px }
.ai-typing i {
  width: 7px; height: 7px; border-radius: 50%;
  background: rgba(255,255,255,0.7);
  animation: ai-dot-bounce 1.2s infinite ease-in-out;
}
.ai-typing i:nth-child(2) { animation-delay: 0.15s }
.ai-typing i:nth-child(3) { animation-delay: 0.3s }
/* 输入框上方的 @ Skill 下拉（Composer）：贴输入区上缘浮出，键盘 ↑↓/Enter 与点击同效 */
.ai-mention {
  position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 30;
  min-width: 300px; max-width: 420px; max-height: 240px; overflowY: auto;
  padding: 4px; border-radius: 12px;
  background: rgba(24,24,28,0.97);
  box-shadow: inset 0 0 0 1px rgba(255,255,255,0.1), 0 8px 24px rgba(0,0,0,0.45);
}
.ai-mention-item {
  display: flex; align-items: center; gap: 8px;
  padding: 7px 10px; border-radius: 8px; cursor: pointer;
}
.ai-mention-item.is-active { background: rgba(250,140,22,0.16) }
.ai-mention-name { font-size: 13px; color: #ffb84d; flex-shrink: 0; fontWeight: 500 }
.ai-mention-name.is-file { color: #6cb2ff; font-family: 'SF Mono', 'Cascadia Code', Consolas, ui-monospace, Menlo, monospace; font-size: 12.5px }
.ai-mention-name.is-link { color: #b37feb }
.ai-mention-desc {
  font-size: 11.5px; color: rgba(255,255,255,0.45);
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* 输入框内引用的特定样式：TextArea 文字透明，同排版的 overlay 叠在下面渲染真实文本，
   已识别引用（@ Skill / / 文件 / // 链接）染对应颜色。排版参数必须与 TextArea 内联
   样式逐字一致（fontSize/lineHeight/padding/换行），否则文字错位；border 1px 用
   inset 1px 抵消。 */
.ai-input-overlay {
  position: absolute; top: 1px; left: 1px; right: 1px; bottom: 1px; z-index: 0;
  padding: 9px 12px; font-size: 14px; line-height: 22px;
  white-space: pre-wrap; overflow-wrap: break-word; word-break: break-word;
  color: rgba(255,255,255,0.85); pointer-events: none; overflow: hidden;
  border-radius: 10px; font-variant-ligatures: none;
}
/* 胶囊样式：padding 撑出胶囊外扩，margin 用等量负值抵消——排版占位宽度不变，
   与透明 textarea 的文字保持逐字对齐；描边用 inset box-shadow（不占宽度）。
   内联元素垂直 padding 只扩背景不动文字，行高不受影响。数值经视觉对比定稿：
   垂直 4.5px 撑出药丸厚度（更高会侵入相邻行），水平 6.5px 两端留白（略压邻字
   半个空格，观感取舍），底色 0.30+描边 0.6 才有 Slack mention 的「物体感」 */
.ai-ref-chip {
  border-radius: 999px;
  padding: 4.5px 6.5px;
  margin: -4.5px -6.5px;
}
.ai-ref-chip.is-skill {
  background: rgba(250,140,22,0.30);
  color: #ffd591;
  box-shadow: inset 0 0 0 1px rgba(250,140,22,0.60);
}
.ai-ref-chip.is-file {
  background: rgba(10,132,255,0.30);
  color: #91caff;
  box-shadow: inset 0 0 0 1px rgba(10,132,255,0.55);
}
.ai-ref-chip.is-link {
  background: rgba(114,46,241,0.32);
  color: #d3adff;
  box-shadow: inset 0 0 0 1px rgba(114,46,241,0.60);
}
/* 用户气泡里的附件胶囊（MessageBubble）：与输入框 .ai-ref-chip is-file 同视觉，
   但没有负 margin 抵消——气泡内无文字对齐约束，保留自然间距即可 */
.ai-attach-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  padding: 1.5px 8px;
  margin: 0 1px;
  background: rgba(10,132,255,0.30);
  color: #91caff;
  box-shadow: inset 0 0 0 1px rgba(10,132,255,0.55);
  font-size: 12px;
  font-family: 'SF Mono', 'Cascadia Code', Consolas, ui-monospace, Menlo, monospace;
  vertical-align: baseline;
}
.ai-mention-hint {
  padding: 6px 10px 4px; margin-top: 2px;
  border-top: 1px solid rgba(255,255,255,0.07);
  font-size: 10.5px; color: rgba(255,255,255,0.3);
}
.ai-md.ai-streaming > :last-child::after {
  content: ''; display: inline-block; width: 8px; height: 14px; margin-left: 3px;
  vertical-align: -2px; border-radius: 1.5px; background: #ffa940;
  animation: ai-blink 1s steps(2, start) infinite;
}
/* Skill 头像（MessageBubble）：AI 回复用了 Skill 时替代机器人头像；多个 Skill 叠放
   （各露 9px），hover 横向展开到 21px 间距看清每一个（Tooltip 列出全部名称）。
   容器定宽 28px，展开部分向右溢出到消息 gap 里，不挤压气泡造成跳动 */
.ai-skill-stack { position: relative; width: 28px; height: 28px; flex-shrink: 0; margin-top: 2px }
.ai-skill-avatar {
  position: absolute; top: 0; left: calc(var(--i) * 9px);
  width: 28px; height: 28px; border-radius: 9px;
  display: flex; align-items: center; justify-content: center; font-size: 14px;
  transition: left 0.18s ease;
}
.ai-skill-stack:hover .ai-skill-avatar { left: calc(var(--i) * 21px) }
.ai-md > *:first-child { margin-top: 0 }
.ai-md > *:last-child { margin-bottom: 0 }
.ai-md p { margin: 0 0 8px }
.ai-md h1, .ai-md h2, .ai-md h3, .ai-md h4 { margin: 14px 0 8px; font-size: 1.05em; line-height: 1.4 }
.ai-md ul, .ai-md ol { margin: 0 0 8px; padding-left: 20px }
.ai-md li { margin: 3px 0 }
.ai-md pre { margin: 0 0 10px; padding: 10px 12px; border-radius: 10px; overflowX: auto }
.ai-md pre code { background: transparent; padding: 0; font-size: 12px }
.ai-md code { font-family: 'SF Mono', 'Cascadia Code', Consolas, ui-monospace, Menlo, monospace }
.ai-md :not(pre) > code { background: rgba(255,255,255,0.1); padding: 1px 5px; border-radius: 5px; font-size: 12px }
.ai-md table { border-collapse: collapse; margin: 0 0 10px; max-width: 100%; display: block; overflowX: auto }
.ai-md th, .ai-md td { border: 1px solid rgba(255,255,255,0.14); padding: 4px 10px; font-size: 12px }
.ai-md blockquote {
  margin: 0 0 8px; padding: 2px 0 2px 10px; border-left: 3px solid rgba(255,159,10,0.5);
  color: rgba(255,255,255,0.6);
}
.ai-md a { color: #69b7ff }
.ai-md hr { border: none; border-top: 1px solid rgba(255,255,255,0.12); margin: 10px 0 }
`

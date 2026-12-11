// 单条聊天气泡：用户右对齐纯文本（橙色系，贴全局按钮主题）；AI 左对齐 markdown +
// 代码高亮（rehype-highlight），流式中内容块行尾带闪烁光标（constants 的 ::after）。
// AI 用了 Skill 时：左侧头像换成 Skill 头像（多个叠放、hover 展开，Tooltip 看名单），
// 气泡按首个 Skill 的色相着色——所用 Skill 取消息落盘的 skills 字段，流式期间从
// 回复开头的 [[skill:名]] 隐形标记解析兜底（标记不进正文展示）。
// 请求失败且没有任何输出时整个气泡渲染为错误样式（红底描边），meta 行只留时间戳；
// 有部分输出的失败保留 markdown 气泡、错误原因放 meta 行（可换行不溢出）。
// docFormat（@写文档 触发的消息）：用户气泡 meta 显示格式 Tag；AI 气泡 meta 行渲染
// 「下载文档」按钮（ai:saveDoc 保存对话框，默认文件名取正文一级标题）。
// React.memo：已完成消息 props 不变不随流式重渲。
import React from 'react'
import { App, Button, Tag, Tooltip } from 'antd'
import {
  CloseCircleOutlined,
  DownloadOutlined,
  PaperClipOutlined,
  RobotOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/github-dark.css'
import { DOC_FORMAT_LABELS, fmtTime, parseSkillMarkers, skillAvatarColors, skillHue } from './constants.js'
import TypingDots from './TypingDots.jsx'

const AVATAR = {
  user: {
    icon: <UserOutlined />,
    background: 'linear-gradient(180deg, rgba(250,140,22,0.4), rgba(250,140,22,0.18))',
    color: '#ffb84d',
  },
  assistant: {
    icon: <RobotOutlined />,
    background: 'linear-gradient(180deg, rgba(10,132,255,0.4), rgba(10,132,255,0.18))',
    color: '#6cb2ff',
  },
}

/**
 * Skill 头像（AI 回复用了 Skill 时替代机器人头像）：单个一枚；多个叠放各露 9px，
 * hover 横向展开（constants 的 .ai-skill-stack），Tooltip 列出全部 @名称。最多展示
 * 3 枚（更多的进 Tooltip），配色按 Skill 名哈希（skillAvatarColors 单一来源）。
 */
function SkillAvatars({ skills }) {
  return (
    <Tooltip
      title={
        <span
          style={{ fontFamily: "'SF Mono', 'Cascadia Code', Consolas, ui-monospace, Menlo, monospace", fontSize: 11.5 }}
        >
          {skills.map((n) => `@${n}`).join('　')}
        </span>
      }
    >
      <span className="ai-skill-stack">
        {skills.slice(0, 3).map((name, i) => (
          <span
            key={name}
            className="ai-skill-avatar"
            style={{ '--i': String(i), zIndex: 10 - i, ...skillAvatarColors(name) }}
          >
            <ThunderboltOutlined />
          </span>
        ))}
      </span>
    </Tooltip>
  )
}

/**
 * 用户消息正文：attachments 里登记的 /绝对路径 引用渲染成文件名胶囊（Tooltip 看全路径），
 * 其余原样 pre-wrap。气泡渲染的是落盘原文，附件识别与主进程展开规则同源（msg.attachments）。
 */
function UserContent({ content, attachments }) {
  if (!attachments?.length) return <span style={{ whiteSpace: 'pre-wrap' }}>{content}</span>
  const segs = []
  let rest = content
  for (const att of attachments) {
    const i = rest.indexOf(att)
    if (i === -1) continue // 用户可能删过引用文本，该附件不渲染胶囊
    if (i > 0) segs.push({ text: rest.slice(0, i) })
    segs.push({ att })
    rest = rest.slice(i + att.length)
  }
  segs.push({ text: rest })
  return (
    <>
      {segs.map((s, i) =>
        s.att ? (
          <Tooltip key={i} title={s.att}>
            <span className="ai-attach-chip">
              <PaperClipOutlined style={{ fontSize: 11 }} />
              {s.att.split('/').pop()}
            </span>
          </Tooltip>
        ) : (
          <span key={i} style={{ whiteSpace: 'pre-wrap' }}>
            {s.text}
          </span>
        ),
      )}
    </>
  )
}

function MessageBubble({ msg, streaming }) {
  const { message } = App.useApp()
  const isUser = msg.role === 'user'
  const av = AVATAR[isUser ? 'user' : 'assistant']
  // 回复正文先剥离开头的 [[skill:名]] 标记；所用 Skill 优先取落盘的 skills（历史消息
  // 主进程已清洗），缺失时回退标记解析（流式期间标记首包即到，未落盘也能显示头像）
  const parsed = isUser ? null : parseSkillMarkers(msg.content || '')
  const content = parsed ? parsed.text : msg.content
  const usedSkills = parsed ? (msg.skills?.length ? msg.skills : parsed.skills) : []
  const skillH = usedSkills.length ? skillHue(usedSkills[0]) : null
  // 流式已开始但还没吐出首字（隐形标记不算正文）：三点弹跳占位；失败且无任何输出：整个气泡即错误提示
  const pending = !isUser && streaming && !content
  const failedOnly = !isUser && msg.error && !content

  // 「下载文档」：保存对话框选位置写 .md（主进程 ai:saveDoc），取消静默、失败才提示
  const download = async () => {
    const res = await window.api.ai.saveDoc({ content: msg.content, format: msg.docFormat })
    if (!res.ok) return message.error(res.error || '保存失败')
    if (res.data?.path) message.success(`文档已保存：${res.data.path}`)
  }
  return (
    <div style={{ display: 'flex', gap: 10, justifyContent: isUser ? 'flex-end' : 'flex-start' }}>
      {!isUser &&
        (usedSkills.length ? (
          <SkillAvatars skills={usedSkills} />
        ) : (
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: 9,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 14,
              flexShrink: 0,
              marginTop: 2,
              background: av.background,
              color: av.color,
            }}
          >
            {av.icon}
          </span>
        ))}
      <div
        style={{
          maxWidth: '78%',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: isUser ? 'flex-end' : 'flex-start',
          gap: 4,
        }}
      >
        <div
          className={isUser || pending || failedOnly ? '' : `ai-md${streaming ? ' ai-streaming' : ''}`}
          style={{
            padding: '9px 13px',
            borderRadius: 14,
            borderBottomLeftRadius: isUser ? 14 : 5,
            borderBottomRightRadius: isUser ? 5 : 14,
            fontSize: 13.5,
            lineHeight: 1.65,
            wordBreak: 'break-word',
            background: isUser
              ? 'rgba(250,140,22,0.14)'
              : failedOnly
                ? 'rgba(255,77,79,0.12)'
                : skillH != null
                  ? `hsla(${skillH},70%,52%,0.13)`
                  : 'rgba(255,255,255,0.06)',
            boxShadow: `inset 0 0 0 1px ${
              isUser
                ? 'rgba(250,140,22,0.22)'
                : failedOnly
                  ? 'rgba(255,77,79,0.32)'
                  : skillH != null
                    ? `hsla(${skillH},70%,55%,0.3)`
                    : 'rgba(255,255,255,0.08)'
            }`,
            color: isUser ? '#ffd8a8' : failedOnly ? '#ff9c96' : 'rgba(255,255,255,0.9)',
          }}
        >
          {isUser ? (
            <UserContent content={msg.content} attachments={msg.attachments} />
          ) : pending ? (
            <TypingDots />
          ) : failedOnly ? (
            <span style={{ wordBreak: 'break-word' }}>
              <CloseCircleOutlined style={{ marginRight: 6, color: '#ff7875' }} />
              生成失败：{msg.error}
            </span>
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
              {content || ' '}
            </ReactMarkdown>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            gap: 6,
            rowGap: 2,
            flexWrap: 'wrap',
            alignItems: 'center',
            fontSize: 11,
            color: 'rgba(255,255,255,0.35)',
          }}
        >
          {msg.error && !failedOnly && (
            <Tooltip title={msg.error}>
              <span style={{ color: '#ff7875', wordBreak: 'break-word' }}>生成失败：{msg.error}</span>
            </Tooltip>
          )}
          {msg.stopped && !msg.error && <Tag style={{ marginInlineEnd: 0 }}>已停止</Tag>}
          {isUser && msg.docFormat && <Tag style={{ marginInlineEnd: 0 }}>{DOC_FORMAT_LABELS[msg.docFormat] || '文档'}</Tag>}
          {!isUser && msg.docFormat && !msg.error && (
            <Button size="small" type="primary" ghost icon={<DownloadOutlined />} onClick={download}>
              下载{DOC_FORMAT_LABELS[msg.docFormat] || '文档'}
            </Button>
          )}
          {!isUser && msg.model && !msg.error && <span>{msg.model}</span>}
          <span>{fmtTime(msg.createdAt)}</span>
        </div>
      </div>
      {isUser && (
        <span
          style={{
            width: 28,
            height: 28,
            borderRadius: 9,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 14,
            flexShrink: 0,
            marginTop: 2,
            background: av.background,
            color: av.color,
          }}
        >
          {av.icon}
        </span>
      )}
    </div>
  )
}

export default React.memo(MessageBubble)

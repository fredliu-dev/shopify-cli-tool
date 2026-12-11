// 聊天室：顶栏（返回 / 项目名 / AI·模型 / 本地路径点击打开 / 清空记录）+ 左侧消息区 +
// 右侧项目链接面板。流式状态机在此：messages（已落盘消息，支持向上分页）+ streaming
// （进行中的 run，含切页后用 ai:activeRun 恢复的场景）；ai:chat* 事件按 projectId 过滤。
import { useEffect, useMemo, useState } from 'react'
import { App, Button, Empty, Popconfirm, Space, Spin, Tag, Tooltip, Typography } from 'antd'
import { ArrowLeftOutlined, ClearOutlined, FolderOpenOutlined } from '@ant-design/icons'
import Composer from './Composer.jsx'
import MessageList from './MessageList.jsx'
import TypingDots from './TypingDots.jsx'
import LinksPanel from './LinksPanel.jsx'
import LinkEditModal from './LinkEditModal.jsx'
import { MAT } from '../crawler/theme.js'

const { Text } = Typography

const PAGE_SIZE = 50

export default function ChatRoom({ projectId, onBack }) {
  const { message } = App.useApp()
  const [project, setProject] = useState(undefined) // undefined=加载中；null=不存在
  const [messages, setMessages] = useState(null) // null=加载中；数组按 seq 升序
  const [hasMore, setHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [firstItemIndex, setFirstItemIndex] = useState(0) // virtuoso 向上 prepend 的锚点
  const [streaming, setStreaming] = useState(null) // { runId, content, skills } | null
  const [editingLink, setEditingLink] = useState(null) // null=关；{}=新增；{ id… }=编辑

  // 挂载：拉项目 meta + 最近消息 + 恢复进行中的流；订阅三个流式事件（cleanup 取消）
  useEffect(() => {
    let alive = true
    setProject(undefined)
    setMessages(null)
    setStreaming(null)
    setHasMore(false)
    setFirstItemIndex(0)
    ;(async () => {
      const [msgsRes, runRes, projsRes] = await Promise.all([
        window.api.ai.messages({ projectId, limit: PAGE_SIZE }),
        window.api.ai.activeRun({ projectId }),
        window.api.ai.projects(),
      ])
      if (!alive) return
      if (msgsRes.ok) {
        setMessages(msgsRes.data.messages || [])
        setHasMore(!!msgsRes.data.hasMore)
      } else {
        message.error(msgsRes.error || '聊天记录加载失败')
        setMessages([])
      }
      if (runRes.ok && runRes.data) {
        setStreaming({ runId: runRes.data.runId, content: runRes.data.content, skills: runRes.data.skills || [] })
      }
      if (projsRes.ok) {
        setProject((projsRes.data || []).find((p) => p.id === projectId) || null)
      }
    })()
    const offDelta = window.api.ai.onChatDelta((p) => {
      if (p.projectId !== projectId) return
      setStreaming((s) => (s && s.runId === p.runId ? { ...s, content: s.content + p.delta } : s))
    })
    const offDone = window.api.ai.onChatDone((p) => {
      if (p.projectId !== projectId) return
      if (p.message) setMessages((m) => [...(m || []), p.message])
      setStreaming((s) => (s && s.runId !== p.runId ? s : null))
    })
    const offError = window.api.ai.onChatError((p) => {
      if (p.projectId !== projectId) return
      if (p.message) setMessages((m) => [...(m || []), p.message])
      setStreaming((s) => (s && s.runId !== p.runId ? s : null))
      message.error(p.error || 'AI 回复出错')
    })
    return () => {
      alive = false
      offDelta()
      offDone()
      offError()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const loadOlder = async () => {
    if (loadingOlder || !hasMore || !messages?.length) return
    setLoadingOlder(true)
    const res = await window.api.ai.messages({ projectId, beforeSeq: messages[0].seq, limit: PAGE_SIZE })
    setLoadingOlder(false)
    if (!res.ok) return
    const older = res.data.messages || []
    setHasMore(!!res.data.hasMore)
    if (older.length) {
      setFirstItemIndex((f) => f - older.length)
      setMessages((m) => [...older, ...m])
    }
  }

  const send = async (text, docFormat, attachments) => {
    // docFormat：「写文档」Skill 发送前弹窗所选输出格式（md / dingtalk），主进程按格式
    // 追加指令并在回复消息上落盘该字段（气泡据此渲染下载入口）；普通消息为 undefined
    // attachments：「选择文件」按钮带上的本机绝对路径（随消息落盘，组装请求时展开内容）
    const res = await window.api.ai.sendChat({ projectId, content: text, docFormat, attachments })
    if (!res.ok) {
      message.error(res.error || '发送失败')
      return false
    }
    setMessages((m) => [...(m || []), res.data.userMsg])
    // skills：显式 @ 引用命中的 Skill——流式占位立即显示对应头像（调度器自动选的
    // 由回复开头 [[skill:名]] 标记解析，MessageBubble 兜底处理）
    setStreaming({ runId: res.data.runId, content: '', skills: res.data.skills || [] })
    return true
  }

  const stop = async () => {
    if (!streaming) return
    const res = await window.api.ai.stopChat({ runId: streaming.runId })
    if (!res.ok) message.error(res.error || '停止失败')
  }

  const clear = async () => {
    const res = await window.api.ai.clearMessages({ projectId })
    if (!res.ok) return message.error(res.error || '清空失败')
    message.success('已清空聊天记录')
    setMessages([])
    setHasMore(false)
    setFirstItemIndex(0)
  }

  const openRepoPath = async () => {
    if (!project?.repoPath) return
    await window.api.shell.openPath(project.repoPath)
  }

  // 虚拟列表数据：已落盘消息 + 流式占位（id 稳定到 runId，流结束移除并追加完整消息）
  const listItems = useMemo(() => {
    if (!streaming) return messages || []
    return [
      ...(messages || []),
      { id: `streaming-${streaming.runId}`, role: 'assistant', content: streaming.content, skills: streaming.skills, streaming: true },
    ]
  }, [messages, streaming])

  if (project === null) {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Empty description="项目不存在或已被删除">
          <Button onClick={onBack}>返回列表</Button>
        </Empty>
      </div>
    )
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      {/* 顶栏 */}
      <header
        style={{
          height: 52,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '0 12px 0 8px',
          borderBottom: `1px solid ${MAT.line}`,
          background: MAT.bar,
          backdropFilter: MAT.blur,
          WebkitBackdropFilter: MAT.blur,
        }}
      >
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={onBack} title="返回项目列表" />
        {project === undefined ? (
          <Spin size="small" />
        ) : (
          <>
            <span
              style={{
                fontSize: 14.5,
                fontWeight: 600,
                color: 'rgba(255,255,255,0.92)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: 260,
              }}
            >
              {project.name}
            </span>
            <Space size={4}>
              <Tag style={{ marginInlineEnd: 0 }}>{project.provider}</Tag>
              <Tag style={{ marginInlineEnd: 0 }}>{project.model}</Tag>
            </Space>
            <Tooltip title={project.repoPath}>
              <Button
                size="small"
                type="text"
                icon={<FolderOpenOutlined />}
                onClick={openRepoPath}
                style={{ maxWidth: 340, overflow: 'hidden' }}
              >
                <span
                  style={{
                    maxWidth: 300,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    verticalAlign: 'middle',
                    fontFamily: "'SF Mono', 'Cascadia Code', Consolas, ui-monospace, Menlo, monospace",
                    fontSize: 11,
                  }}
                >
                  {project.repoPath}
                </span>
              </Button>
            </Tooltip>
          </>
        )}
        <div style={{ flex: 1 }} />
        <Popconfirm title="清空该项目的聊天记录？" onConfirm={clear} okText="清空" cancelText="取消">
          <Button icon={<ClearOutlined />} disabled={streaming}>
            清空记录
          </Button>
        </Popconfirm>
      </header>

      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {/* 左：消息区 + 输入区 */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {messages === null ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <TypingDots scale={1.15} />
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                正在加载聊天记录…
              </Text>
            </div>
          ) : listItems.length === 0 ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={<Text type="secondary">向 AI 描述你的需求，开始这个项目的开发</Text>}
              />
            </div>
          ) : (
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <MessageList
                items={listItems}
                firstItemIndex={firstItemIndex}
                hasMore={hasMore}
                loadingOlder={loadingOlder}
                onLoadOlder={loadOlder}
              />
              {loadingOlder && (
                <div style={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)' }}>
                  <Spin size="small" />
                </div>
              )}
            </div>
          )}
          <Composer
            projectId={projectId}
            links={project?.links || []}
            streaming={!!streaming}
            disabled={project === undefined || project === null}
            onSend={send}
            onStop={stop}
            onAddLink={() => setEditingLink({})}
          />
        </div>

        {/* 右：项目链接面板（项目 meta 加载完成后渲染） */}
        {project ? (
          <LinksPanel
            project={project}
            onUpdated={setProject}
            onAdd={() => setEditingLink({})}
            onEdit={(l) => setEditingLink(l)}
          />
        ) : (
          <aside style={{ width: 280, flexShrink: 0, borderLeft: `1px solid ${MAT.line}` }} />
        )}
      </div>

      {/* 新增/编辑链接弹窗（输入区按钮与右侧面板共用） */}
      <LinkEditModal
        open={!!editingLink}
        projectId={projectId}
        link={editingLink}
        onClose={() => setEditingLink(null)}
        onDone={(p) => {
          setEditingLink(null)
          setProject(p)
        }}
      />
    </div>
  )
}

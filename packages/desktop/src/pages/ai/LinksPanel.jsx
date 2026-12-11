// 聊天室右侧「项目链接」面板：卡片列表（类型 Tag 配色 + 名称 + 地址单行省略），
// 点击卡片用系统浏览器打开（shell.openExternal）；hover 浮出 编辑 / 重命名 / 删除。
// 新增/编辑弹窗（LinkEditModal）由 ChatRoom 持有，这里只抛 onAdd / onEdit；
// 重命名是仅改名称的小弹窗（内联 Modal）。
const LINK_CARD_CSS = `
.ai-link-card { transition: background 0.2s, border-color 0.2s; cursor: pointer }
.ai-link-card:hover { background: rgba(255,255,255,0.08); border-color: rgba(255,255,255,0.18) }
.ai-link-card .ai-link-actions { opacity: 0; transition: opacity 0.2s }
.ai-link-card:hover .ai-link-actions { opacity: 1 }
`
import { useState } from 'react'
import { App, Button, Empty, Input, Modal, Popconfirm, Tag, Tooltip, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, ExportOutlined, FontSizeOutlined, PlusOutlined } from '@ant-design/icons'
import { linkTypeOf } from './constants.js'

const { Text } = Typography

export default function LinksPanel({ project, onUpdated, onAdd, onEdit }) {
  const { message } = App.useApp()
  const links = project?.links || []
  const [renaming, setRenaming] = useState(null) // link 对象
  const [renameValue, setRenameValue] = useState('')

  const open = async (url) => {
    if (!/^https?:\/\//i.test(url)) return message.warning('链接地址不合法')
    const res = await window.api.shell.openExternal(url)
    if (res && res.ok === false) message.error(res.error || '打开失败')
  }

  const rename = async () => {
    const name = renameValue.trim()
    if (!name) return message.warning('名称不能为空')
    const res = await window.api.ai.saveLink({
      projectId: project.id,
      link: { id: renaming.id, type: renaming.type, name, url: renaming.url },
    })
    if (!res.ok) return message.error(res.error || '重命名失败')
    setRenaming(null)
    onUpdated?.(res.data)
  }

  const remove = async (link) => {
    const res = await window.api.ai.removeLink({ projectId: project.id, linkId: link.id })
    if (res.ok) {
      message.success('已删除')
      onUpdated?.(res.data)
    } else {
      message.error(res.error || '删除失败')
    }
  }

  return (
    <aside
      style={{
        width: 280,
        flexShrink: 0,
        borderLeft: '1px solid rgba(255,255,255,0.075)',
        background: 'rgba(22,22,26,0.5)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <style>{LINK_CARD_CSS}</style>
      <div
        style={{
          height: 52,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 14px 0 18px',
          borderBottom: '1px solid rgba(255,255,255,0.075)',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.85)' }}>项目链接</span>
        <Button size="small" type="text" icon={<PlusOutlined />} onClick={onAdd} title="新增链接" />
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 12 }}>
        {links.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <Text type="secondary" style={{ fontSize: 12 }}>
                还没有链接
              </Text>
            }
            style={{ marginTop: 60 }}
          >
            <Button size="small" icon={<PlusOutlined />} onClick={onAdd}>
              添加设计稿 / PRD 等文档链接
            </Button>
          </Empty>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {links.map((l) => {
              const t = linkTypeOf(l.type)
              return (
                <div
                  key={l.id}
                  className="ai-link-card"
                  style={{
                    borderRadius: 12,
                    padding: '9px 10px 7px',
                    background: 'rgba(255,255,255,0.045)',
                    border: '1px solid rgba(255,255,255,0.075)',
                  }}
                  onClick={() => open(l.url)}
                  title="点击在浏览器打开"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Tag color={t.color} style={{ marginInlineEnd: 0, flexShrink: 0, fontSize: 11, lineHeight: '18px' }}>
                      {t.label}
                    </Tag>
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 12.5,
                        fontWeight: 500,
                        color: 'rgba(255,255,255,0.88)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {l.name}
                    </span>
                    <span className="ai-link-actions" style={{ display: 'flex', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="small"
                        type="text"
                        icon={<FontSizeOutlined />}
                        title="重命名"
                        onClick={() => {
                          setRenaming(l)
                          setRenameValue(l.name)
                        }}
                      />
                      <Button size="small" type="text" icon={<EditOutlined />} title="编辑" onClick={() => onEdit(l)} />
                      <Popconfirm title="删除该链接？" onConfirm={() => remove(l)} okText="删除" cancelText="取消">
                        <Button size="small" type="text" danger icon={<DeleteOutlined />} title="删除" />
                      </Popconfirm>
                    </span>
                  </div>
                  <Tooltip title={l.url}>
                    <div
                      style={{
                        marginTop: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 11,
                        color: 'rgba(255,255,255,0.38)',
                        overflow: 'hidden',
                      }}
                    >
                      <ExportOutlined style={{ fontSize: 10, flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.url}</span>
                    </div>
                  </Tooltip>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Modal
        title="重命名链接"
        open={!!renaming}
        onOk={rename}
        onCancel={() => setRenaming(null)}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
      >
        <Input
          autoFocus
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onPressEnter={rename}
          maxLength={50}
          placeholder="链接名称"
        />
      </Modal>
    </aside>
  )
}

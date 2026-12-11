// AI 开发项目列表视图：卡片网格（毛玻璃 + 悬停抬升，同爬虫项目列表风格），
// 新建 / 重命名 / 删除，点卡片进聊天室。卡片展示：项目名 / 本地路径 / AI·模型 / 更新时间。
import { useEffect, useState } from 'react'
import { App, Button, Col, Empty, Input, Modal, Popconfirm, Row, Space, Spin, Tag, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, MessageOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { EASE, INK, LIFT, MAT, iconChip } from '../crawler/theme.js'
import CreateProjectModal from './CreateProjectModal.jsx'
import { chipColorOf, fmtTime } from './constants.js'

const { Text } = Typography

const CARD_CSS = `
.proj-card { transition: transform 0.28s ${EASE}, background 0.28s ${EASE}, border-color 0.28s ${EASE}, box-shadow 0.28s ${EASE}; }
.proj-card:hover { transform: translateY(-2px); background: rgba(255,255,255,0.075); border-color: rgba(255,255,255,0.2); box-shadow: ${LIFT}; }
.proj-card:active { transform: translateY(0); }
.proj-card .proj-actions { opacity: 0; transition: opacity 0.2s ${EASE}; }
.proj-card:hover .proj-actions { opacity: 1; }
`

export default function ProjectList({ onOpen }) {
  const { message } = App.useApp()
  const [projects, setProjects] = useState(null) // null=加载中
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState(null) // { id, name }
  const [renameValue, setRenameValue] = useState('')

  const refresh = async () => {
    const res = await window.api.ai.projects()
    if (res.ok) setProjects(res.data || [])
    else {
      message.error(res.error || '项目列表加载失败')
      setProjects([])
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  const rename = async () => {
    const name = renameValue.trim()
    if (!name) return message.warning('项目名不能为空')
    const res = await window.api.ai.updateProject({ id: renaming.id, patch: { name } })
    if (!res.ok) return message.error(res.error || '重命名失败')
    setRenaming(null)
    refresh()
  }

  const remove = async (id) => {
    const res = await window.api.ai.deleteProject(id)
    if (!res.ok) return message.error(res.error || '删除失败')
    message.success('已删除')
    refresh()
  }

  return (
    <div style={{ padding: '30px 38px', height: '100%', overflowY: 'auto' }}>
      <style>{CARD_CSS}</style>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 26 }}>
        <div>
          <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.4px', color: INK[1], lineHeight: 1.2 }}>
            AI 开发项目
          </div>
          <Text type="secondary" style={{ fontSize: 13, marginTop: 6, display: 'block' }}>
            绑定本地项目与 AI 助手，聊天记录保存在本机
          </Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
          新建项目
        </Button>
      </div>

      {projects === null ? (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin />
        </div>
      ) : projects.length === 0 ? (
        <Empty style={{ marginTop: 80 }} description="还没有 AI 开发项目" image={Empty.PRESENTED_IMAGE_SIMPLE}>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            创建第一个项目
          </Button>
        </Empty>
      ) : (
        <Row gutter={[16, 16]}>
          {projects.map((p) => (
            <Col key={p.id} xs={24} sm={12} md={8} lg={6}>
              <div
                className="proj-card"
                style={{
                  borderRadius: 16,
                  padding: '16px 16px 12px',
                  background: MAT.card,
                  backdropFilter: MAT.blur,
                  WebkitBackdropFilter: MAT.blur,
                  border: `1px solid ${MAT.line}`,
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
                  cursor: 'pointer',
                }}
                onClick={() => onOpen(p.id)}
                title="打开聊天室"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={iconChip(chipColorOf(p.id), 32, 17)}>
                    <MessageOutlined />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      title={p.name}
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: INK[1],
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.name}
                    </div>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      更新于 {fmtTime(p.updatedAt)}
                    </Text>
                  </div>
                </div>
                <div
                  title={p.repoPath}
                  style={{
                    marginTop: 10,
                    fontSize: 11,
                    fontFamily: "'SF Mono', 'Cascadia Code', Consolas, ui-monospace, Menlo, monospace",
                    color: INK[3],
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {p.repoPath}
                </div>
                <div
                  className="proj-actions"
                  style={{ display: 'flex', gap: 2, marginTop: 10, justifyContent: 'space-between', alignItems: 'center' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span style={{ display: 'flex', gap: 4 }}>
                    <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>{p.provider}</Tag>
                    <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>{p.model}</Tag>
                  </span>
                  <Space size={0}>
                    <Button size="small" type="text" icon={<RightOutlined />} onClick={() => onOpen(p.id)} title="打开聊天室" />
                    <Button
                      size="small"
                      type="text"
                      icon={<EditOutlined />}
                      onClick={() => {
                        setRenaming(p)
                        setRenameValue(p.name)
                      }}
                      title="重命名"
                    />
                    <Popconfirm
                      title="删除该项目？"
                      description="仅删除 AI 模块的项目与聊天记录，本地代码仓库不受影响"
                      onConfirm={() => remove(p.id)}
                      okText="删除"
                      cancelText="取消"
                    >
                      <Button size="small" type="text" danger icon={<DeleteOutlined />} title="删除" />
                    </Popconfirm>
                  </Space>
                </div>
              </div>
            </Col>
          ))}
        </Row>
      )}

      <CreateProjectModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(p) => {
          setCreating(false)
          onOpen(p.id)
        }}
      />

      <Modal
        title="重命名项目"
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
          maxLength={30}
        />
      </Modal>
    </div>
  )
}

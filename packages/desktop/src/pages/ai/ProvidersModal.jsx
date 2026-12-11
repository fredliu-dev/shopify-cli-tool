// 「AI 管理」弹窗（左上角头像菜单入口）：已绑定 AI 列表（Key 掩码 / 默认模型 / 绑定时间）
// + 绑定新 AI / 编辑 / 解绑 + Figma 访问令牌（聊天引用 Figma 链接时主进程自动拉设计稿）。
// 编辑与新增复用 BindAiModal（保存即 upsert 覆盖）；解绑被项目引用的 AI 会被主进程拒绝。
import { useEffect, useState } from 'react'
import { App, Button, Divider, Empty, Input, List, Modal, Popconfirm, Space, Spin, Tag, Tooltip, Typography } from 'antd'
import { BgColorsOutlined, DeleteOutlined, EditOutlined, PlusOutlined, RobotOutlined } from '@ant-design/icons'
import { PROVIDER_REGISTRY } from '@shopify-cli-tool/core/ai-registry'
import BindAiModal from './BindAiModal.jsx'
import { fmtTime } from './constants.js'

const { Text } = Typography

const maskKey = (key) => {
  if (!key) return ''
  if (key.length <= 8) return '****'
  return `${key.slice(0, 4)}****${key.slice(-4)}`
}

export default function ProvidersModal({ open, onClose }) {
  const { message } = App.useApp()
  const [config, setConfig] = useState(null) // null=加载中
  const [editing, setEditing] = useState(null) // null=关；{}=新增；{ id, ...saved }=编辑
  const [figmaInput, setFigmaInput] = useState('')
  const [figmaSaving, setFigmaSaving] = useState(false)

  const refresh = async () => {
    const res = await window.api.ai.getConfig()
    setConfig(res.ok ? res.data : { providers: {} })
  }

  useEffect(() => {
    if (open) {
      setConfig(null)
      setEditing(null)
      setFigmaInput('')
      refresh()
    }
  }, [open])

  // Figma 令牌：保存前主进程先校验（/v1/me），空值=解绑
  const saveFigma = async (unbind) => {
    setFigmaSaving(true)
    const res = await window.api.ai.saveFigmaToken(unbind ? '' : figmaInput)
    setFigmaSaving(false)
    if (!res.ok) return message.error(res.error || '保存失败')
    if (unbind) {
      message.success('已解绑 Figma 令牌')
      setFigmaInput('')
    } else {
      message.success(res.data.account ? `Figma 令牌已绑定（${res.data.account}）` : 'Figma 令牌已绑定')
      setFigmaInput('')
    }
    refresh()
  }

  const remove = async (id) => {
    const res = await window.api.ai.removeProvider(id)
    if (res.ok) {
      message.success('已解绑')
      refresh()
    } else {
      message.error(res.error || '解绑失败')
    }
  }

  const entries = Object.entries(config?.providers || {})

  return (
    <>
      <Modal
        title="AI 管理"
        open={open}
        onCancel={onClose}
        footer={null}
        destroyOnHidden
        width={560}
      >
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <Button icon={<PlusOutlined />} onClick={() => setEditing({})}>
            绑定新 AI
          </Button>
        </div>
        {config === null ? (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <Spin />
          </div>
        ) : entries.length === 0 ? (
          <Empty
            image={<RobotOutlined style={{ fontSize: 40, color: 'rgba(255,255,255,0.25)' }} />}
            description={
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                还没有绑定 AI，创建 AI 开发项目前需要先绑定
              </Text>
            }
          >
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing({})}>
              绑定 AI
            </Button>
          </Empty>
        ) : (
          <List
            dataSource={entries}
            renderItem={([id, p]) => (
              <List.Item
                actions={[
                  <Button
                    key="edit"
                    size="small"
                    type="text"
                    icon={<EditOutlined />}
                    title="编辑"
                    onClick={() => setEditing({ id, ...p })}
                  />,
                  <Popconfirm
                    key="remove"
                    title={`解绑 ${PROVIDER_REGISTRY[id]?.name || id}？`}
                    description="被项目引用的 AI 无法解绑"
                    onConfirm={() => remove(id)}
                    okText="解绑"
                    cancelText="取消"
                  >
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} title="解绑" />
                  </Popconfirm>,
                ]}
              >
                <List.Item.Meta
                  avatar={
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 17,
                        color: '#6cb2ff',
                        background: 'linear-gradient(180deg, rgba(10,132,255,0.4), rgba(10,132,255,0.18))',
                        boxShadow: 'inset 0 0 0 1px rgba(10,132,255,0.24)',
                      }}
                    >
                      <RobotOutlined />
                    </span>
                  }
                  title={
                    <Space size={6}>
                      <span>{PROVIDER_REGISTRY[id]?.name || id}</span>
                      <Tag style={{ marginInlineEnd: 0 }}>{p.model}</Tag>
                    </Space>
                  }
                  description={
                    <Space size={10} style={{ fontSize: 11.5 }}>
                      <Tooltip title={p.apiKey}>
                        <Text type="secondary" style={{ fontFamily: 'monospace' }}>
                          {maskKey(p.apiKey)}
                        </Text>
                      </Tooltip>
                      <Text type="secondary">绑定于 {fmtTime(p.boundAt)}</Text>
                    </Space>
                  }
                />
              </List.Item>
            )}
          />
        )}

        {/* Figma 访问令牌：聊天里引用 Figma 链接（//设计稿 或裸链）时主进程自动拉设计稿结构发给 AI */}
        <Divider orientation="left" orientationMargin={0} style={{ margin: '20px 0 12px', color: 'rgba(255,255,255,0.65)', fontSize: 13 }}>
          <BgColorsOutlined /> Figma 设计稿访问
        </Divider>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input.Password
            placeholder="个人访问令牌（figd_ 开头）"
            value={figmaInput}
            onChange={(e) => setFigmaInput(e.target.value)}
            style={{ flex: 1 }}
            autoComplete="new-password"
          />
          <Button loading={figmaSaving} disabled={!figmaInput.trim()} onClick={() => saveFigma(false)}>
            绑定
          </Button>
          {config?.figmaToken ? (
            <Popconfirm title="解绑 Figma 令牌？" description="聊天将无法自动读取设计稿" onConfirm={() => saveFigma(true)} okText="解绑" cancelText="取消">
              <Button danger loading={figmaSaving}>
                解绑
              </Button>
            </Popconfirm>
          ) : null}
        </div>
        <Text type="secondary" style={{ display: 'block', fontSize: 11.5, marginTop: 8, lineHeight: 1.7 }}>
          {config?.figmaToken
            ? `已绑定 ${maskKey(config.figmaToken)}。聊天里引用 Figma 链接时自动拉取设计稿结构（图层/尺寸/文本/配色）发给 AI。`
            : '绑定后，聊天里引用 Figma 链接时自动拉取设计稿结构发给 AI。令牌在 Figma → Settings → Security → Personal access tokens 生成（选只读内容权限即可）。'}
        </Text>
      </Modal>

      <BindAiModal
        open={!!editing}
        existing={editing?.id ? editing : undefined}
        onClose={() => setEditing(null)}
        onDone={() => {
          setEditing(null)
          refresh()
        }}
      />
    </>
  )
}

// 「Skill 管理」弹窗（左上角头像菜单入口）：Skill = 可复用提示词片段，全局配置（不分项目）。
// 系统 Skill 写在代码里（ai-registry.js SYSTEM_SKILLS，只读可查看）；本地 Skill 存
// ai-skills.json，可增删改查。聊天输入 @ 引用本地 Skill，发送时展开为提示块发给模型。
import { useEffect, useState } from 'react'
import { App, Button, Empty, Form, Input, Modal, Popconfirm, Space, Spin, Tag, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { skillAvatarColors } from './constants.js'

const { Text } = Typography

// 新建/编辑本地 Skill：名称（无空白、全局唯一）+ 描述（下拉里的一句话说明）+ 内容（提示词）
function SkillEditModal({ open, existing, onClose, onDone }) {
  const { message } = App.useApp()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        name: existing?.name || '',
        description: existing?.description || '',
        content: existing?.content || '',
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existing])

  const submit = async (vals) => {
    setLoading(true)
    const res = await window.api.ai.saveSkill({ id: existing?.id, ...vals })
    setLoading(false)
    if (res.ok) {
      message.success(existing ? 'Skill 已更新' : 'Skill 已创建')
      onDone?.(res.data)
    } else {
      message.error(res.error || '保存失败')
    }
  }

  return (
    <Modal
      title={existing ? '编辑 Skill' : '新建 Skill'}
      open={open}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
      width={520}
    >
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item
          name="name"
          label="名称"
          rules={[
            { required: true, message: '请输入名称' },
            { pattern: /^\S+$/, message: '名称不能包含空格或换行（聊天里用 @名称 引用）' },
          ]}
          extra="聊天输入 @ 引用（@后接名称），发送时自动展开为提示块"
        >
          <Input placeholder="如：代码审查" maxLength={20} autoFocus />
        </Form.Item>
        <Form.Item name="description" label="描述">
          <Input placeholder="一句话说明（@ 下拉里展示）" maxLength={40} />
        </Form.Item>
        <Form.Item
          name="content"
          label="内容"
          rules={[{ required: true, message: '请输入提示词内容' }]}
        >
          <Input.TextArea placeholder="发送消息时展开给 AI 的完整提示词" autoSize={{ minRows: 6, maxRows: 14 }} />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={loading}>
          保存
        </Button>
      </Form>
    </Modal>
  )
}

export default function SkillsModal({ open, onClose }) {
  const { message } = App.useApp()
  const [data, setData] = useState(null) // null=加载中；{ system, local }
  const [editing, setEditing] = useState(null) // null=关；{}=新增；{ id… }=编辑
  const [viewing, setViewing] = useState(null) // 系统只读查看

  const refresh = async () => {
    const res = await window.api.ai.getSkills()
    setData(res.ok ? res.data : { system: [], local: [] })
  }

  useEffect(() => {
    if (open) {
      setData(null)
      setEditing(null)
      setViewing(null)
      refresh()
    }
  }, [open])

  const remove = async (id) => {
    const res = await window.api.ai.removeSkill(id)
    if (res.ok) {
      message.success('已删除')
      refresh()
    } else {
      message.error(res.error || '删除失败')
    }
  }

  return (
    <>
      <Modal title="Skill 管理" open={open} onCancel={onClose} footer={null} destroyOnHidden width={600}>
        {data === null ? (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <Spin />
          </div>
        ) : (
          <>
            {/* 本地 Skill：可增删改查，聊天 @ 引用的就是这些。名称/描述/内容预览各占
                一行、单行省略——窄窗口下不会把中文挤成孤字换行，操作按钮与首行对齐 */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>本地 Skill</span>
                <Button icon={<PlusOutlined />} onClick={() => setEditing({})}>
                  新建 Skill
                </Button>
              </div>
              <Text type="secondary" style={{ fontSize: 11.5 }}>
                聊天输入 @ 引用，发送时展开给 AI
              </Text>
            </div>
            {data.local.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={<Text type="secondary" style={{ fontSize: 12 }}>还没有本地 Skill，点右上角新建</Text>}
                style={{ padding: '8px 0 16px' }}
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.local.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.04)',
                      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.07)',
                    }}
                  >
                    <span
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 9,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 15,
                        flexShrink: 0,
                        ...skillAvatarColors(s.name),
                      }}
                    >
                      <ThunderboltOutlined />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        title={s.name}
                        style={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        @{s.name}
                      </div>
                      {s.description && (
                        <div
                          title={s.description}
                          style={{
                            fontSize: 11.5,
                            color: 'rgba(255,255,255,0.5)',
                            marginTop: 2,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {s.description}
                        </div>
                      )}
                      <div
                        title={s.content}
                        style={{
                          fontSize: 11,
                          color: 'rgba(255,255,255,0.32)',
                          marginTop: 3,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {s.content}
                      </div>
                    </div>
                    <Space size={0} style={{ flexShrink: 0, marginTop: 1 }}>
                      <Button size="small" type="text" icon={<EditOutlined />} title="编辑" onClick={() => setEditing(s)} />
                      <Popconfirm
                        title={`删除 Skill「${s.name}」？`}
                        description="聊天里的 @ 引用将不再展开"
                        onConfirm={() => remove(s.id)}
                        okText="删除"
                        cancelText="取消"
                      >
                        <Button size="small" type="text" danger icon={<DeleteOutlined />} title="删除" />
                      </Popconfirm>
                    </Space>
                  </div>
                ))}
              </div>
            )}

            {/* 系统 Skill：代码内置，只读。名称定宽 + 描述 flex 省略——各行名称/标签/
                描述起始位置垂直对齐，不随名称长短锯齿错位 */}
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: 16, paddingTop: 14 }}>
              <div style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>系统 Skill</span>
                <Text type="secondary" style={{ fontSize: 11.5, display: 'block', marginTop: 3 }}>
                  代码内置只读，可查看内容作参考
                </Text>
              </div>
              {data.system.map((s, i) => (
                <div
                  key={s.name}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '9px 4px',
                    ...(i < data.system.length - 1 ? { borderBottom: '1px solid rgba(255,255,255,0.05)' } : {}),
                  }}
                >
                  <span
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 9,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 15,
                      color: '#9d9daa',
                      background: 'rgba(255,255,255,0.07)',
                      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.09)',
                      flexShrink: 0,
                    }}
                  >
                    <ThunderboltOutlined />
                  </span>
                  <span
                    title={s.name}
                    style={{
                      width: 110,
                      flexShrink: 0,
                      fontSize: 13,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {s.name}
                  </span>
                  <Tag style={{ marginInlineEnd: 0, flexShrink: 0 }}>系统</Tag>
                  {s.description && (
                    <span
                      title={s.description}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 11.5,
                        color: 'rgba(255,255,255,0.45)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {s.description}
                    </span>
                  )}
                  <Button
                    size="small"
                    type="text"
                    icon={<EyeOutlined />}
                    title="查看内容"
                    onClick={() => setViewing(s)}
                    style={{ flexShrink: 0 }}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>

      {/* 系统只读查看：名称/描述/内容（不可编辑） */}
      <Modal
        title={
          <Space size={8}>
            <span>{viewing?.name}</span>
            <Tag style={{ marginInlineEnd: 0 }}>系统</Tag>
          </Space>
        }
        open={!!viewing}
        onCancel={() => setViewing(null)}
        footer={<Button onClick={() => setViewing(null)}>关闭</Button>}
        destroyOnHidden
        width={560}
      >
        {viewing?.description && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {viewing.description}
          </Text>
        )}
        <div
          style={{
            marginTop: 10,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'rgba(255,255,255,0.05)',
            boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)',
            fontSize: 12.5,
            lineHeight: 1.7,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: '55vh',
            overflowY: 'auto',
          }}
        >
          {viewing?.content}
        </div>
      </Modal>

      <SkillEditModal
        open={!!editing}
        existing={editing?.id ? editing : undefined}
        onClose={() => setEditing(null)}
        onDone={(next) => {
          setEditing(null)
          setData(next)
        }}
      />
    </>
  )
}

// 链接新增/编辑弹窗（二合一：link 带 id 为编辑）：类型下拉（六类）+ 名称 + 地址。
// 保存走 ai:saveLink（主进程 upsert + 白名单校验），onDone 回传更新后的项目。
import { useEffect, useState } from 'react'
import { App, Button, Form, Input, Modal, Select } from 'antd'
import { LINK_TYPES } from './constants.js'

export default function LinkEditModal({ open, projectId, link, onClose, onDone }) {
  const { message } = App.useApp()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        type: link?.type ?? 'design',
        name: link?.name ?? '',
        url: link?.url ?? '',
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, link])

  const submit = async (vals) => {
    setLoading(true)
    const res = await window.api.ai.saveLink({ projectId, link: { id: link?.id, ...vals } })
    setLoading(false)
    if (res.ok) {
      message.success(link?.id ? '链接已更新' : '链接已添加')
      onDone?.(res.data)
    } else {
      message.error(res.error || '保存失败')
    }
  }

  return (
    <Modal
      title={link?.id ? '编辑链接' : '添加链接'}
      open={open}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="type" label="链接类型" rules={[{ required: true, message: '请选择链接类型' }]}>
          <Select placeholder="如：设计稿 / PRD 文档" options={LINK_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
        </Form.Item>
        <Form.Item name="name" label="链接名称" rules={[{ required: true, message: '请输入链接名称' }]}>
          <Input placeholder="如：首页改版 Figma" maxLength={50} />
        </Form.Item>
        <Form.Item
          name="url"
          label="链接地址"
          rules={[
            { required: true, message: '请输入链接地址' },
            { pattern: /^https?:\/\/.+/i, message: '需以 http(s):// 开头' },
          ]}
        >
          <Input placeholder="https://…" />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={loading}>
          保存
        </Button>
      </Form>
    </Modal>
  )
}

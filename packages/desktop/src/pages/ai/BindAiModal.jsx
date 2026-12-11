// 「绑定 AI」弹窗：选择提供商（注册表，目前智谱 GLM）→ 填 API Key（本地明文存储，
// 同 GitHub Token / TAPD token 的既有约定）→ 接口地址与默认模型（带回填默认值、可改）。
// API Key 提示旁有「打开官网」直达链接（注册表 siteUrl，去官网申请 Key）。
// 「测试连接」用表单当前值发一条极小请求验证（未保存也可测）。传 existing 为编辑模式：
// 回填已绑定配置并锁定提供商（保存即 upsert 覆盖）。
import { useEffect, useState } from 'react'
import { App, AutoComplete, Button, Form, Input, Modal, Select, Space, Typography } from 'antd'
import { ApiOutlined, ExportOutlined } from '@ant-design/icons'
import { PROVIDER_REGISTRY } from '@shopify-cli-tool/core/ai-registry'

const { Link, Text } = Typography

const PROVIDER_OPTIONS = Object.entries(PROVIDER_REGISTRY).map(([id, p]) => ({ value: id, label: p.name }))

export default function BindAiModal({ open, defaultProvider, existing, onClose, onDone }) {
  const { message } = App.useApp()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    if (open) {
      const first = existing?.id || defaultProvider || PROVIDER_OPTIONS[0]?.value
      const reg = PROVIDER_REGISTRY[first]
      form.setFieldsValue({
        provider: first,
        apiKey: existing?.apiKey ?? '',
        baseUrl: existing?.baseUrl || reg?.baseUrl,
        model: existing?.model || reg?.models?.[0],
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultProvider, existing])

  const applyProviderDefaults = (providerId) => {
    const reg = PROVIDER_REGISTRY[providerId]
    if (!reg) return
    form.setFieldsValue({ baseUrl: reg.baseUrl, model: reg.models?.[0] })
  }

  const submit = async (vals) => {
    setLoading(true)
    const res = await window.api.ai.saveProvider(vals)
    setLoading(false)
    if (res.ok) {
      message.success(existing ? '已更新绑定' : `已绑定 ${PROVIDER_REGISTRY[vals.provider]?.name || vals.provider}`)
      onDone?.(res.data)
    } else {
      message.error(res.error || '保存失败')
    }
  }

  const test = async () => {
    const values = form.getFieldsValue()
    if (!values.apiKey?.trim()) return message.warning('请先填写 API Key')
    setTesting(true)
    const res = await window.api.ai.testProvider(values)
    setTesting(false)
    if (res.ok) message.success(`连接成功（${res.data.latencyMs} ms，模型 ${res.data.model}）`)
    else message.error(res.error || '连接失败')
  }

  const provider = Form.useWatch('provider', form)
  const reg = PROVIDER_REGISTRY[provider]
  const keyHint = reg?.keyHint
  const siteUrl = reg?.siteUrl

  return (
    <Modal title={existing ? '编辑 AI 绑定' : '绑定 AI'} open={open} onCancel={onClose} footer={null} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="provider" label="AI 提供商" rules={[{ required: true, message: '请选择 AI 提供商' }]}>
          <Select
            options={PROVIDER_OPTIONS}
            onChange={applyProviderDefaults}
            disabled={!!existing}
          />
        </Form.Item>
        <Form.Item
          name="apiKey"
          label="API Key"
          rules={[{ required: true, message: '请输入 API Key' }]}
          extra={
            (keyHint || siteUrl) && (
              <Space size={6}>
                {keyHint && (
                  <Text type="secondary" style={{ fontSize: 11.5 }}>
                    {keyHint}
                  </Text>
                )}
                {siteUrl && (
                  <Link
                    style={{ fontSize: 11.5 }}
                    onClick={() => window.api.shell.openExternal(siteUrl)}
                  >
                    <ExportOutlined /> 打开官网
                  </Link>
                )}
              </Space>
            )
          }
        >
          <Input.Password placeholder="粘贴 API Key" autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="baseUrl"
          label="接口地址"
          rules={[
            { required: true, message: '请输入接口地址' },
            { pattern: /^https?:\/\//i, message: '需以 http(s):// 开头' },
          ]}
        >
          <Input placeholder="OpenAI 兼容接口根地址（到 /v4 这一级）" />
        </Form.Item>
        <Form.Item name="model" label="默认模型" rules={[{ required: true, message: '请选择或输入模型' }]}>
          <AutoComplete
            placeholder="可下拉选择或手动输入模型 ID"
            options={(reg?.models || []).map((m) => ({ value: m }))}
            filterOption={(input, opt) => String(opt.value).toLowerCase().includes(input.toLowerCase())}
          />
        </Form.Item>
        <Space>
          <Button icon={<ApiOutlined />} onClick={test} loading={testing}>
            测试连接
          </Button>
          <Button type="primary" htmlType="submit" loading={loading}>
            保存绑定
          </Button>
        </Space>
      </Form>
    </Modal>
  )
}

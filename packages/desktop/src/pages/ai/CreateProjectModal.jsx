// 「创建项目」弹窗：项目名称 + 本地项目（下拉选「本地项目」模块工作区扫描出的仓库，
// 非任意文件夹）+ AI（必填，只列已绑定的提供商）+ 模型。打开时若还没有任何已绑定 AI，
// 先渲染引导态（空提示 + 「绑定 AI」按钮，嵌套 BindAiModal），绑定成功回填继续创建流程。
import { useCallback, useEffect, useMemo, useState } from 'react'
import { App, Alert, AutoComplete, Button, Empty, Form, Input, Modal, Select, Spin, Typography } from 'antd'
import { ReloadOutlined, RobotOutlined } from '@ant-design/icons'
import { PROVIDER_REGISTRY } from '@shopify-cli-tool/core/ai-registry'
import BindAiModal from './BindAiModal.jsx'

const { Text } = Typography

export default function CreateProjectModal({ open, onClose, onCreated }) {
  const { message } = App.useApp()
  const [form] = Form.useForm()
  const [config, setConfig] = useState(null) // null=加载中；{ providers: {} } 决定是否走引导态
  const [preset, setPreset] = useState(null) // { provider, model }：Form 首次挂载的默认选中
  const [binding, setBinding] = useState(false)
  const [loading, setLoading] = useState(false)
  const [repos, setRepos] = useState([]) // 本地项目模块工作区扫描出的仓库（options 数据源）
  const [reposLoading, setReposLoading] = useState(false)
  const [workspaceDir, setWorkspaceDir] = useState('')

  const providers = useMemo(() => Object.keys(config?.providers || {}), [config])

  // 扫描「本地项目」模块的工作区仓库（模块未配置工作区则列表为空，占位提示去配置）
  const scanRepos = useCallback(async (dir) => {
    if (!dir) {
      setRepos([])
      return
    }
    setReposLoading(true)
    const res = await window.api.repos.scan(dir)
    setReposLoading(false)
    setRepos(res.ok ? res.data || [] : [])
    if (!res.ok) message.error(res.error || '扫描本地项目失败')
  }, [message])

  useEffect(() => {
    if (!open) return
    setConfig(null)
    setPreset(null)
    setRepos([])
    ;(async () => {
      const [res, settings] = await Promise.all([window.api.ai.getConfig(), window.api.settings.get()])
      const cfg = res.ok ? res.data : { providers: {} }
      setConfig(cfg)
      // 已有绑定：默认选中第一个提供商与其保存的模型（Form 随同一次渲染挂载，initialValues 生效）
      const first = Object.keys(cfg.providers)[0]
      if (first) setPreset({ provider: first, model: cfg.providers[first]?.model })
      const dir = settings?.workspaceDir || ''
      setWorkspaceDir(dir)
      scanRepos(dir)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 绑定完成回填：Form 因 providers 由空变非空才首次挂载，preset 即 initialValues，
  // 选中刚绑的提供商并带出默认模型，继续创建（避免对未挂载的 Form 调 setFieldsValue）
  const onBound = (nextConfig) => {
    setConfig(nextConfig)
    setBinding(false)
    const id = Object.keys(nextConfig.providers)[0]
    if (id) setPreset({ provider: id, model: nextConfig.providers[id]?.model })
  }

  const applyProviderDefaults = (providerId) => {
    const saved = config?.providers?.[providerId]
    form.setFieldsValue({ model: saved?.model || PROVIDER_REGISTRY[providerId]?.models?.[0] })
  }

  const submit = async (vals) => {
    setLoading(true)
    const res = await window.api.ai.createProject(vals)
    setLoading(false)
    if (res.ok) {
      message.success('项目已创建')
      onCreated?.(res.data)
    } else {
      message.error(res.error || '创建失败')
    }
  }

  const provider = Form.useWatch('provider', form)

  // 选项搜索：仓库名 / 路径 / 当前分支任一命中即保留
  const filterRepo = (input, opt) => {
    const q = String(input).toLowerCase()
    const r = opt.repo || {}
    return (
      String(r.name || '').toLowerCase().includes(q) ||
      String(r.path || '').toLowerCase().includes(q) ||
      String(r.currentBranch || '').toLowerCase().includes(q)
    )
  }

  return (
    <Modal title="创建 AI 开发项目" open={open} onCancel={onClose} footer={null} destroyOnHidden width={560}>
      {config && providers.length === 0 ? (
        <div style={{ padding: '8px 4px 4px' }}>
          <Empty
            image={<RobotOutlined style={{ fontSize: 42, color: 'rgba(255,255,255,0.25)' }} />}
            description="还没有绑定 AI，创建项目前请先绑定"
          >
            <Button type="primary" icon={<RobotOutlined />} onClick={() => setBinding(true)}>
              绑定 AI
            </Button>
          </Empty>
          <Alert
            style={{ marginTop: 18 }}
            type="info"
            showIcon
            message="API Key 仅保存在本机配置文件中（与其他项目配置一致）"
          />
        </div>
      ) : config ? (
        <Form
          form={form}
          layout="vertical"
          initialValues={preset ? { provider: preset.provider, model: preset.model } : undefined}
          onFinish={submit}
        >
          <Form.Item name="name" label="项目名称" rules={[{ required: true, message: '请输入项目名称' }]}>
            <Input placeholder="如：店铺首页改版" maxLength={30} autoFocus />
          </Form.Item>
          <Form.Item
            name="repoPath"
            label={
              <span>
                本地项目
                <Text
                  type="secondary"
                  style={{ fontSize: 11.5, marginLeft: 8, cursor: 'pointer' }}
                  onClick={() => scanRepos(workspaceDir)}
                >
                  <ReloadOutlined spin={reposLoading} /> 重新扫描
                </Text>
              </span>
            }
            rules={[{ required: true, message: '请选择本地项目' }]}
          >
            <Select
              placeholder={workspaceDir ? '搜索并选择本地项目仓库' : '请先在「本地项目」模块配置工作区'}
              showSearch
              allowClear
              loading={reposLoading}
              options={repos.map((r) => ({
                value: r.path,
                repo: r,
                label: (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span style={{ fontWeight: 500, flexShrink: 0 }}>{r.name}</span>
                    {r.currentBranch && (
                      <Text type="secondary" style={{ fontSize: 11, flexShrink: 0 }}>
                        @{r.currentBranch}
                      </Text>
                    )}
                    <Text
                      type="secondary"
                      ellipsis
                      style={{ fontSize: 11, flex: 1, minWidth: 0 }}
                      title={r.path}
                    >
                      {r.path}
                    </Text>
                  </div>
                ),
              }))}
              filterOption={filterRepo}
              notFoundContent={
                reposLoading ? (
                  <div style={{ textAlign: 'center', padding: 12 }}>
                    <Spin size="small" />
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: 12 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {workspaceDir ? '工作区内没有扫描到仓库' : '请先在「本地项目」模块配置工作区文件夹'}
                    </Text>
                  </div>
                )
              }
            />
          </Form.Item>
          {/* 直接用 flex 布局分两列（antd Space 会给子项套 .ant-space-item 包装层，
              内部 Form.Item 的 flex:1 失效导致模型输入框被压扁，故不用 Space） */}
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <Form.Item
              name="provider"
              label="AI"
              style={{ width: 200, flexShrink: 0 }}
              rules={[{ required: true, message: '请选择 AI' }]}
            >
              <Select
                placeholder="选择已绑定的 AI"
                options={providers.map((id) => ({ value: id, label: PROVIDER_REGISTRY[id]?.name || id }))}
                onChange={applyProviderDefaults}
              />
            </Form.Item>
            <Form.Item
              name="model"
              label="模型"
              style={{ flex: 1, minWidth: 0 }}
              rules={[{ required: true, message: '请选择或输入模型' }]}
            >
              <AutoComplete
                placeholder="可下拉选择或手动输入"
                options={(PROVIDER_REGISTRY[provider]?.models || []).map((m) => ({ value: m }))}
                filterOption={(input, opt) => String(opt.value).toLowerCase().includes(input.toLowerCase())}
              />
            </Form.Item>
          </div>
          <Button type="primary" htmlType="submit" loading={loading}>
            创建项目
          </Button>
        </Form>
      ) : null}
      <BindAiModal
        open={binding}
        onClose={() => setBinding(false)}
        onDone={onBound}
      />
    </Modal>
  )
}

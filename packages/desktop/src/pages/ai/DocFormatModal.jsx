// 「写文档」输出格式选择弹窗（Composer 发送前拦截弹出）：Markdown（标准 .md，可下载
// 归档）或钉钉组件文档（write-doc 规范：固定目录 8 要素、纯 - 列表、表格优先，粘贴
// 钉钉在线文档即用）。取消（右上角 × / 底部按钮 / ESC）不发送，消息原文保留在输入框。
import { Button, Modal } from 'antd'
import { DingtalkOutlined, FileMarkdownOutlined } from '@ant-design/icons'

const OPTION_CSS = `
.doc-fmt-card { cursor: pointer; transition: background 0.2s, border-color 0.2s; }
.doc-fmt-card:hover { background: rgba(255,255,255,0.07); border-color: rgba(250,140,22,0.55); }
`

const OPTIONS = [
  {
    value: 'md',
    icon: <FileMarkdownOutlined />,
    title: 'Markdown 文档',
    desc: '标准 .md 格式：标题层级 / 表格 / 代码块完整保留，适合入库与本地归档',
    color: '#6cb2ff',
    bg: 'linear-gradient(180deg, rgba(10,132,255,0.35), rgba(10,132,255,0.15))',
  },
  {
    value: 'dingtalk',
    icon: <DingtalkOutlined />,
    title: '钉钉组件文档',
    desc: '按钉钉规范适配：固定目录 8 要素、纯 - 列表、表格优先，复制粘贴到钉钉即用',
    color: '#69c0ff',
    bg: 'linear-gradient(180deg, rgba(19,194,194,0.35), rgba(19,194,194,0.15))',
  },
]

export default function DocFormatModal({ open, onChoose, onCancel }) {
  return (
    <Modal title="选择文档输出格式" open={open} onCancel={onCancel} footer={null} width={520} destroyOnHidden>
      <style>{OPTION_CSS}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
        {OPTIONS.map((o) => (
          <div
            key={o.value}
            className="doc-fmt-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 14px',
              borderRadius: 12,
              background: 'rgba(255,255,255,0.04)',
              boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)',
            }}
            onClick={() => onChoose(o.value)}
          >
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 17,
                color: o.color,
                background: o.bg,
                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.1)',
                flexShrink: 0,
              }}
            >
              {o.icon}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{o.title}</div>
              <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.5)', marginTop: 2, lineHeight: 1.6 }}>{o.desc}</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ textAlign: 'right', marginTop: 14 }}>
        <Button onClick={onCancel}>取消（不发送）</Button>
      </div>
    </Modal>
  )
}

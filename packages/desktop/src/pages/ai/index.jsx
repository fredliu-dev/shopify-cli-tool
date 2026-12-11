// AI 开发页（主窗口左侧栏切换进入）：项目列表 / 聊天室两视图切换（组件内 state，
// 同爬虫页不上 hash 子路由）。页面基底不自铺背景（壳层该页为纯 #0d0d0f），
// GLOBAL_CSS 注入细滚动条 / 流式光标 / markdown 排版，作用域限 .ai-root。
import { useState } from 'react'
import ProjectList from './ProjectList.jsx'
import ChatRoom from './ChatRoom.jsx'
import { GLOBAL_CSS } from './constants.js'

export default function AiPage() {
  const [projectId, setProjectId] = useState(null)

  return (
    <div className="ai-root" style={{ height: '100%' }}>
      <style>{GLOBAL_CSS}</style>
      {projectId === null ? (
        <ProjectList onOpen={setProjectId} />
      ) : (
        <ChatRoom projectId={projectId} onBack={() => setProjectId(null)} />
      )}
    </div>
  )
}

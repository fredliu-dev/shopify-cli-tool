// 三点弹跳 loading：聊天记录加载中、AI 流式尚未吐出首个字符时的时间占位。
// 动画样式在 constants.js 的 GLOBAL_CSS（.ai-typing），此处只出三个点。
export default function TypingDots({ scale = 1 }) {
  return (
    <span
      className="ai-typing"
      style={{ transform: `scale(${scale})`, transformOrigin: 'center' }}
      aria-label="加载中"
    >
      <i />
      <i />
      <i />
    </span>
  )
}

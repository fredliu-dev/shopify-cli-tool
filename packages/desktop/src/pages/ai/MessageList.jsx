// 消息区（react-virtuoso 虚拟列表）：气泡为动态高度 markdown，antd 自带 rc-virtual-list
// 只支持定高故不可用。followOutput 在贴底时平滑跟底（用户上翻不强行拉回）；
// firstItemIndex + 向上 prepend 更早消息保持滚动位置不跳（virtuoso 官方 prepend 方案）。
import { Virtuoso } from 'react-virtuoso'
import MessageBubble from './MessageBubble.jsx'

export default function MessageList({ items, firstItemIndex, hasMore, loadingOlder, onLoadOlder }) {
  return (
    <Virtuoso
      style={{ height: '100%' }}
      data={items}
      computeItemKey={(_, item) => item.id}
      initialTopMostItemIndex={Math.max(0, items.length - 1)}
      firstItemIndex={firstItemIndex}
      followOutput={(isAtBottom) => (isAtBottom ? 'smooth' : false)}
      startReached={() => {
        if (hasMore && !loadingOlder) onLoadOlder()
      }}
      itemContent={(_, item) => (
        <div style={{ padding: '8px 20px' }}>
          <MessageBubble msg={item} streaming={!!item.streaming} />
        </div>
      )}
    />
  )
}

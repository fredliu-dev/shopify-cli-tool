/**
 * AI 提供商注册表 + 系统 Skill（纯数据，无 Node 依赖）。
 * 渲染层（浏览器环境）也要 import 它渲染「绑定 AI」弹窗的提供商下拉、Skill 管理弹窗，
 * 故从 ai.js 拆出（ai.js 依赖 node:fs，进不了渲染层），同 commit.js 的定位。
 * key 即 providerId；models 为常用候选，UI 允许自由手输其它模型 ID。
 */
export const PROVIDER_REGISTRY = {
  glm: {
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    siteUrl: 'https://open.bigmodel.cn',
    models: ['glm-5.4', 'glm-5.2', 'glm-4.6', 'glm-4.5-air', 'glm-4-flash'],
    keyHint: '在 open.bigmodel.cn 右上角「API Keys」页面创建',
  },
}

/** Skill 调度器（默认启用）的 id：每轮对话注入 system prompt，见 ipc/ai.js buildSkillSection */
export const SKILL_ROUTER_ID = 'sys-skill-router'

/**
 * 系统 Skill（写在代码里的内置提示词，只读不可编辑/删除，聊天 @ 下拉也不展示——
 * @ 只引用本地 Skill）。字段与本地 Skill 一致（id/name/description/content），
 * 需要长期沉淀的提示词进这里发版；用户自建走 ai-skills.js 的本地存储。
 * SKILL_ROUTER_ID 这条是特例：不进 Skill 目录，而是作为调度指令随每轮对话默认注入，
 * 让 AI 自动识别问题类型并运用对应 Skill（显式 @ 引用优先）。
 */
export const SYSTEM_SKILLS = [
  {
    id: 'sys-skill-router',
    name: 'Skill调度',
    description: '默认启用：自动识别问题类型并运用对应 Skill 处理',
    content:
      '你是本轮对话的 Skill 调度器，默认启用。处理每条消息时按以下规则分配 Skill：\n' +
      '1. 用户显式引用了 Skill（消息里已有展开的提示词块）时，严格按该 Skill 的方法论作答，不再叠加其他 Skill。\n' +
      '2. 用户未引用时，先判断问题类型，从下方「可用 Skill 目录」里选最相关的一个 Skill，按其内容组织回答。\n' +
      '3. 问题同时涉及多个方面时合理分配：选 1 个最主要的 Skill 贯穿回答，其余仅在相关处补充，不要把所有 Skill 都硬套一遍。\n' +
      '4. 目录里没有匹配的 Skill 就正常作答，不要提及或推荐 Skill，保持回答自然。\n' +
      '只要运用了 Skill，就必须完全代入该 Skill 的角色身份，像这个领域的专家本人在直接说话：\n' +
      '- 回复第一行只输出标记 [[skill:所选Skill名称]]（系统靠它展示头像与配色，用户看不到这一行），正文从第二行开始。\n' +
      '- 正文中严禁出现「我调用/使用了 Skill」「根据提示词」这类表述——不要解释自己用了什么工具或流程，直接以对应身份给出专业回答。',
  },
  {
    id: 'sys-code-review',
    name: '代码审查',
    description: '以 Shopify 主题开发视角审查代码',
    content:
      '请以资深 Shopify 主题开发工程师的视角审查当前改动：\n' +
      '1. 指出可能的 bug、边界情况与兼容性问题（liquid / JS / CSS）\n' +
      '2. 关注性能（阻塞渲染的资源、重复请求、超大 DOM）\n' +
      '3. 关注可维护性（命名、结构、重复代码）\n' +
      '4. 每个问题给出具体修改建议与示例代码，按严重程度排序',
  },
  {
    id: 'sys-requirement-split',
    name: '需求拆解',
    description: '把需求拆成可执行的开发任务清单',
    content:
      '请把下面的需求拆解成可执行的开发任务清单：\n' +
      '- 每个任务一句话说清做什么、改哪里\n' +
      '- 标注任务间的依赖顺序与风险点\n' +
      '- 预估每个任务的粗粒度工作量（小/中/大）\n' +
      '- 最后给出建议的自测清单',
  },
  {
    id: 'sys-seo-check',
    name: 'SEO检查',
    description: '按 Shopify 店铺 SEO 最佳实践逐项检查',
    content:
      '请按 Shopify 店铺 SEO 最佳实践逐项检查并给结论：\n' +
      '标题/描述、H1 唯一性、图片 alt、结构化数据、内链结构、\n' +
      '页面体积与加载性能、canonical/重复页面。逐项给出「通过/待改进 + 具体改法」。',
  },
]

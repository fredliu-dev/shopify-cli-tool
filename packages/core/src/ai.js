/**
 * AI 提供商配置持久化（headless）：存到 userDataDir()/ai.json。
 * 结构 { providers: { <providerId>: { apiKey, baseUrl, model, boundAt } } }。
 * apiKey 明文本地保存（同 tapd.json token 的既有约定，仅本机自用）。
 * 未来接入新 AI（deepseek/qwen/kimi…）只需在 ai-registry.js 增项，此处结构不变。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { userDataDir, ensureDataDir } from './paths.js'
import { PROVIDER_REGISTRY } from './ai-registry.js'

const DATA_DIR = userDataDir()
const AI_FILE = join(DATA_DIR, 'ai.json')

/**
 * 读取 AI 配置。文件缺失或解析失败返回 { providers: {} }。
 * figmaToken：Figma 个人访问令牌（figd_ 开头，AI 模块拉设计稿结构用，空=未绑定）。
 * @returns {{ providers: Record<string, { apiKey: string, baseUrl: string, model: string, boundAt?: string }>, figmaToken?: string }}
 */
export function loadAiConfig() {
  ensureDataDir()
  if (!existsSync(AI_FILE)) return { providers: {} }
  try {
    const raw = JSON.parse(readFileSync(AI_FILE, 'utf8'))
    if (raw && typeof raw === 'object' && raw.providers && typeof raw.providers === 'object') {
      return { providers: raw.providers, figmaToken: typeof raw.figmaToken === 'string' ? raw.figmaToken : '' }
    }
    return { providers: {} }
  } catch {
    return { providers: {} }
  }
}

/** Figma 个人访问令牌（Figma → Settings → Security → Personal access tokens 生成） */
export function getFigmaToken() {
  return loadAiConfig().figmaToken || ''
}

/** 绑定/解绑（传空串解绑）Figma 令牌，与 providers 同存 ai.json */
export function saveFigmaToken(token) {
  const config = loadAiConfig()
  config.figmaToken = (token || '').trim()
  return saveAiConfig(config)
}

function saveAiConfig(config) {
  ensureDataDir()
  writeFileSync(AI_FILE, JSON.stringify(config, null, 2), 'utf8')
  return config
}

/**
 * 绑定（新增/更新）一个提供商，缺省值回落注册表默认。
 * @param {string} providerId
 * @param {{ apiKey: string, baseUrl?: string, model?: string }} data
 * @returns {{ apiKey: string, baseUrl: string, model: string, boundAt: string }} 绑定后的完整配置
 */
export function saveAiProvider(providerId, data) {
  const reg = PROVIDER_REGISTRY[providerId] || {}
  const prev = loadAiConfig().providers[providerId] || {}
  const next = {
    apiKey: (data.apiKey || '').trim(),
    baseUrl: (data.baseUrl || '').trim() || prev.baseUrl || reg.baseUrl || '',
    model: (data.model || '').trim() || prev.model || reg.models?.[0] || '',
    boundAt: new Date().toISOString(),
  }
  const config = loadAiConfig()
  config.providers[providerId] = next
  saveAiConfig(config)
  return next
}

/**
 * 解绑提供商（调用方需先确认没有项目引用它）。
 * @param {string} providerId
 */
export function removeAiProvider(providerId) {
  const config = loadAiConfig()
  delete config.providers[providerId]
  return saveAiConfig(config)
}

/**
 * 取某提供商生效配置：已绑定值优先，缺省回落注册表（name 便于提示层展示）。
 * @param {string} providerId
 * @returns {{ apiKey: string, baseUrl: string, model: string, name: string }}
 */
export function getAiProviderConfig(providerId) {
  const saved = loadAiConfig().providers[providerId]
  const reg = PROVIDER_REGISTRY[providerId] || {}
  return {
    apiKey: saved?.apiKey || '',
    baseUrl: saved?.baseUrl || reg.baseUrl || '',
    model: saved?.model || reg.models?.[0] || '',
    name: reg.name || providerId,
  }
}

/** 配置文件路径（供调试/提示使用） */
export function getAiConfigFile() {
  return AI_FILE
}

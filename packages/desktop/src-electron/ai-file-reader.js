/**
 * AI 文件引用读取（聊天输入「/相对路径」引用的文件 → 模型友好文本），ipc/ai.js 的
 * expandFileRefs 调用，所有 Skill 共用这条通道。按扩展名分派：
 *   txt / md / json / 代码等文本 → 原样 utf8
 *   csv / tsv                    → 解析（含引号包裹/换行字段）转 Markdown 表格
 *   xls / xlsx / xlsm            → SheetJS 逐 sheet 转 Markdown 表格（懒加载）
 *   docx（钉钉文档导出）          → mammoth 转 HTML 再转 Markdown，表格结构保留（懒加载）
 * 图片/压缩包等纯二进制不转换（标注未附内容）。行数/字符数都有上限，防大文件打爆上下文。
 * 解析库只在真正引用到对应类型时才 import，不拖慢主进程启动。
 */
import { readFileSync } from 'node:fs'

// 单文件字符上限（超长截断加注）；单条消息最多引用的文件数在 ipc/ai.js 的 FILE_REF_MAX
export const FILE_CONTENT_MAX = 8000

// 形态上限：表格最多带的行数、xlsx 最多读的 sheet 数
const TABLE_ROW_MAX = 60
const XLSX_SHEET_MAX = 5

// 无文本语义的二进制扩展名（图片/压缩包/字体/媒体，读取时标注「内容未附上」）
const BIN_FILE_EXT = /\.(png|jpe?g|gif|webp|ico|svgz|pdf|zip|gz|bz2|7z|rar|mp3|mp4|mov|avi|woff2?|ttf|eot|otf|class|exe|dmg)$/i

/** 截断到 FILE_CONTENT_MAX（超长加注，模型能感知内容不完整） */
function cap(text) {
  return text.length > FILE_CONTENT_MAX ? text.slice(0, FILE_CONTENT_MAX) + '\n…（文件过长已截断）' : text
}

/**
 * 分隔符文本（CSV/TSV）→ 二维数组。手写状态机解析：双引号包裹的字段可含分隔符与
 * 换行，字段内双引号转义为两个连续双引号（RFC 4180）。
 */
function parseDelimited(text, delim) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += c
    } else if (c === '"') inQuotes = true
    else if (c === delim) {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (c !== '\r') field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  // 丢全空行（Excel 导出常见的尾随空行）
  return rows.filter((r) => r.some((v) => v.trim() !== ''))
}

/** 单元格文本 → Markdown 表格单元格（竖杠转义、换行压成空格） */
const cellOf = (v) => String(v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')

/** 二维数组 → Markdown 表格（首行作表头；超行数上限截断加注） */
function rowsToMarkdownTable(rows) {
  if (!rows.length) return '（空表格）'
  const use = rows.slice(0, TABLE_ROW_MAX)
  const width = use.reduce((w, r) => Math.max(w, r.length), 1)
  const line = (r) => '| ' + Array.from({ length: width }, (_, i) => cellOf(r[i])).join(' | ') + ' |'
  const out = [line(use[0]), '|' + ' --- |'.repeat(width), ...use.slice(1).map(line)]
  if (rows.length > TABLE_ROW_MAX) out.push(`…（共 ${rows.length} 行，仅带前 ${TABLE_ROW_MAX} 行）`)
  return out.join('\n')
}

/** xlsx/xls → 逐 sheet Markdown 表格（SheetJS 懒加载；日期等按显示值取字符串） */
async function readSpreadsheet(full) {
  const mod = await import('xlsx')
  const XLSX = mod.default ?? mod
  const wb = XLSX.readFile(full)
  const names = wb.SheetNames.slice(0, XLSX_SHEET_MAX)
  const parts = names.map((name) => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const table = rowsToMarkdownTable(rows)
    return wb.SheetNames.length > 1 ? `### Sheet：${name}\n${table}` : table
  })
  if (wb.SheetNames.length > names.length) parts.push(`…（共 ${wb.SheetNames.length} 个 sheet，仅带前 ${names.length} 个）`)
  return parts.join('\n\n')
}

/** mammoth 的 HTML 实体还原 + 行内标签剥除（<strong>/<em> 保留语义记号） */
function inlineToText(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(strong|b)>/gi, '**')
    .replace(/<\/?(em|i)>/gi, '*')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** docx 内嵌 HTML（mammoth 输出，标签集固定）→ Markdown：标题/列表/表格/段落 */
function docxHtmlToMarkdown(html) {
  let s = html
  // 表格先行处理（回调里整表替换，避免行级正则互相干扰）
  s = s.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, inner) => {
    const rows = [...inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
      [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => inlineToText(c[1])),
    )
    if (!rows.length) return ''
    const width = Math.max(...rows.map((r) => r.length))
    const line = (r) => '| ' + Array.from({ length: width }, (_, i) => cellOf(r[i] ?? '')).join(' | ') + ' |'
    return [line(rows[0]), '|' + ' --- |'.repeat(width), ...rows.slice(1).map(line)].join('\n')
  })
  s = s
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lv, t) => `\n\n${'#'.repeat(Number(lv))} ${inlineToText(t)}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, t) => `\n- ${inlineToText(t)}`)
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_m, t) => `\n${inlineToText(t)}\n`)
  return cap(s.replace(/\n{3,}/g, '\n\n').trim())
}

/** docx（钉钉文档导出）→ Markdown（mammoth 转 HTML 再转；图片只剩占位说明） */
async function readDocx(full) {
  const mod = await import('mammoth')
  const mammoth = mod.default ?? mod
  const { value: html } = await mammoth.convertToHtml({ path: full })
  return docxHtmlToMarkdown(html)
}

/**
 * 读取文件并转成模型友好的文本。
 * @param {string} full 绝对路径（expandFileRefs 已做仓库内校验）
 * @param {string} rel 展示用相对路径（按扩展名分派）
 * @returns {Promise<{ text: string } | { note: string }>} text=模型可读正文（已截断）；
 *   note=不附内容的原因（二进制/读取失败），调用方把原因附在引用原文后面
 */
export async function readFileForModel(full, rel) {
  try {
    if (BIN_FILE_EXT.test(rel)) return { note: '（二进制文件，内容未附上）' }
    if (/\.(csv|tsv)$/i.test(rel)) {
      const raw = readFileSync(full, 'utf8').replace(/^\uFEFF/, '') // 去 BOM
      const rows = parseDelimited(raw, rel.toLowerCase().endsWith('.tsv') ? '\t' : ',')
      return { text: cap(`（${rel.toLowerCase().endsWith('.tsv') ? 'TSV' : 'CSV'} 表格，已转换为 Markdown）\n\n${rowsToMarkdownTable(rows)}`) }
    }
    if (/\.(xlsx|xlsm|xls)$/i.test(rel)) {
      return { text: cap(`（Excel 表格，已按 sheet 转换为 Markdown）\n\n${await readSpreadsheet(full)}`) }
    }
    if (/\.docx$/i.test(rel)) {
      return { text: cap(`（Word/钉钉文档导出，已转换为 Markdown）\n\n${await readDocx(full)}`) }
    }
    return { text: cap(readFileSync(full, 'utf8')) }
  } catch {
    return { note: '（文件读取失败，内容未附上）' }
  }
}

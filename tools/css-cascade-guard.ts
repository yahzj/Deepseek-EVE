/**
 * 样式层叠护栏（2026-12-27 · 现货页「行业图/买卖报价」页签错位事故）
 *
 * 为什么需要：`ui/layoutStyles.ts` 在运行时把 `styles-modern.css` / `styles-classic.css`
 * 动态追加到 `<head>` 末尾，晚于全部组件样式加载。若一个元素的组件类在组件 CSS 里用
 * 单类选择器声明 `display`（如 `.pvs-work-tabs { display: none }`），同一元素又挂着
 * 布局样式的通用类（如 `.app-subtabs { display: flex }`），同特异性下后者胜出 ⇒
 * 组件想隐藏/切换的布局被冲掉（现货页工作页签顶到网格第一格、右侧大片空白）。
 *
 * 检查：
 *   ① 从两份布局样式提取「单类选择器 + display」规则；
 *   ② 从其余组件样式提取「单类选择器 + display」规则；
 *   ③ 扫 TSX 的 className 字面量：同一元素同时挂布局类与组件类、双方都声明 display
 *      且值不同 ⇒ 布局样式后加载且同特异性会覆盖，判为失败。
 *   修法：给组件规则加祖先/同级限定提高特异性（如 `.pvs-spot > .pvs-work-tabs`）。
 *
 * 用法：`npm run ui:rot-check`（随 T0-style / T1 / T2 跑）或单独 `tsx tools/css-cascade-guard.ts`。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const RENDERER = 'apps/desktop/src/renderer/src'
const LAYOUT_FILES = [
  `${RENDERER}/ui/layout-css/styles-modern.css`,
  `${RENDERER}/ui/layout-css/styles-classic.css`,
]

interface CssRule {
  selectors: string[]
  display: string
  conditional: boolean
}

function parseCss(css: string): CssRule[] {
  const clean = css.replace(/@import[^;]*;/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  function walk(text: string, conditional: boolean) {
    let i = 0
    while (i < text.length) {
      const open = text.indexOf('{', i)
      if (open === -1) break
      const prelude = text.slice(i, open).trim()
      let depth = 1
      let j = open + 1
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth++
        else if (text[j] === '}') depth--
        if (depth === 0) break
        j++
      }
      const body = text.slice(open + 1, j)
      if (prelude.startsWith('@')) {
        if (/^@(media|supports|container|layer)\b/.test(prelude)) walk(body, true)
      } else if (!body.includes('{')) {
        const display = /(?:^|;)\s*display\s*:\s*([^;]+)/i.exec(body)?.[1]?.trim()
        if (display) {
          rules.push({ selectors: prelude.split(',').map((s) => s.trim()), display, conditional })
        }
      }
      i = j + 1
    }
  }
  walk(clean, false)
  return rules
}

const SINGLE_CLASS = /^\.([A-Za-z_][\w-]*)$/

function singleClassMap(files: string[]): Map<string, Array<{ file: string; display: string; conditional: boolean }>> {
  const map = new Map<string, Array<{ file: string; display: string; conditional: boolean }>>()
  for (const file of files) {
    const css = readFileSync(join(ROOT, file), 'utf8')
    for (const rule of parseCss(css)) {
      for (const selector of rule.selectors) {
        const m = SINGLE_CLASS.exec(selector)
        if (!m) continue
        const list = map.get(m[1]) ?? []
        list.push({ file, display: rule.display, conditional: rule.conditional })
        map.set(m[1], list)
      }
    }
  }
  return map
}

function listFiles(dir: string, ext: string, skip: (rel: string) => boolean): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      if (skip(rel + '/')) continue
      out.push(...listFiles(rel, ext, skip))
    } else if (entry.name.endsWith(ext)) {
      out.push(rel)
    }
  }
  return out
}

function stringTokens(expr: string): string[] {
  const tokens: string[] = []
  const re = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
  let m: RegExpExecArray | null
  while ((m = re.exec(expr))) {
    for (const t of m[2].split(/\s+/)) if (t) tokens.push(t.replace(/\$\{[\s\S]*$/, ''))
  }
  return tokens
}

function classNameBlocks(source: string): string[][] {
  const blocks: string[][] = []
  const re = /\bclassName\s*=\s*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source))) {
    let i = re.lastIndex
    while (i < source.length && /\s/.test(source[i])) i++
    if (source[i] === '"' || source[i] === "'") {
      const q = source[i]
      let j = i + 1
      while (j < source.length && source[j] !== q) j += source[j] === '\\' ? 2 : 1
      blocks.push(source.slice(i + 1, j).split(/\s+/).filter(Boolean))
      re.lastIndex = j + 1
    } else if (source[i] === '{') {
      let depth = 0
      let quote = ''
      let j = i
      for (; j < source.length; j++) {
        const c = source[j]
        if (quote) {
          if (c === '\\') j++
          else if (c === quote) quote = ''
          continue
        }
        if (c === '"' || c === "'" || c === '`') quote = c
        else if (c === '{') depth++
        else if (c === '}') {
          depth--
          if (depth === 0) break
        }
      }
      blocks.push(stringTokens(source.slice(i + 1, j)))
      re.lastIndex = j + 1
    }
  }
  return blocks
}

const layoutFiles = LAYOUT_FILES.filter((f) => {
  try {
    readFileSync(join(ROOT, f), 'utf8')
    return true
  } catch {
    return false
  }
})
const layoutMap = singleClassMap(layoutFiles)

const isLayoutCss = (rel: string) => rel.includes('/ui/layout-css/') || rel.endsWith('/styles.css')
const componentCss = listFiles(RENDERER, '.css', isLayoutCss)
const componentMap = singleClassMap(componentCss)

const failures: string[] = []
for (const tsx of listFiles(RENDERER, '.tsx', () => false)) {
  const source = readFileSync(join(ROOT, tsx), 'utf8')
  for (const tokens of classNameBlocks(source)) {
    const layoutHits = tokens.filter((t) => layoutMap.has(t))
    const componentHits = tokens.filter((t) => componentMap.has(t) && !layoutMap.has(t))
    if (!layoutHits.length || !componentHits.length) continue
    for (const lc of layoutHits) {
      const layoutTops = layoutMap.get(lc)!.filter((d) => !d.conditional)
      if (!layoutTops.length) continue
      for (const cc of componentHits) {
        const compTops = componentMap.get(cc)!.filter((d) => !d.conditional)
        for (const l of layoutTops) {
          for (const c of compTops) {
            if (l.display === c.display) continue
            failures.push(
              `${relative(ROOT, tsx).split('\\').join('/')} 的 className 同时挂了布局类 .${lc} 与组件类 .${cc}：` +
                `布局样式（后加载）的 .${lc} 声明 display: ${l.display}，` +
                `组件样式（${c.file}）的 .${cc} 声明 display: ${c.display} 会被同特异性覆盖；` +
                `请给组件规则加祖先限定提高特异性（如 .pvs-spot > .${cc}）`,
            )
          }
        }
      }
    }
  }
}

const uniqueFailures = [...new Set(failures)]
if (uniqueFailures.length) {
  console.error('✗ 样式层叠护栏失败：以下组件类的 display 会被后加载的布局样式覆盖')
  for (const line of uniqueFailures) console.error('  - ' + line)
  process.exit(1)
}
console.log(`✅ 样式层叠护栏通过（布局样式单类 display 规则 ${layoutMap.size} 个，组件样式 ${componentMap.size} 个，无同元素同特异性覆盖）`)

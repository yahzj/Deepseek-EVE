/**
 * 网页版（GitHub Pages）构建：入口复用桌面 renderer 全部源码（App/GameEngine/样式），
 * @whale/* 源码直连（与桌面 electron-vite 同 alias）；持久化在浏览器无 window.whale 时
 * 自动降级 localStorage（renderer/game/storage.ts）。
 *
 * **两套布局两套样式**（2026-09-25 船长令：「默认旧档采用旧界面」＋「旧版 = main 上当前使用的界面」）：
 * 外壳有两份（`ui/AppShell.tsx` 的 modern / classic），样式也拆成两份
 * （`apps/desktop/src/renderer/src/ui/layout-css/styles-*.css`，入库的生成件，
 * 由 `tools/layout-css-split.ts` 生成）—— 两份类名高度重叠，同时加载必然互相串味
 * ⇒ 由 `ui/layoutStyles.ts` 按布局**只加载一份**（`?url` 各自打成独立 CSS，PostCSS 照跑）。
 */
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import obfuscatorPlugin from 'vite-plugin-javascript-obfuscator'
/** 客户端版本三件套（版本号 / 构建 sha / 构建时刻）——与桌面构建**共用同一份**（见该文件头注） */
import { buildInfoDefine } from '../tools/build-info'
import { releaseRightsBannerPlugin, releaseRightsPlugin } from '../tools/release-rights'

const alias = {
  '@whale/core': resolve('../packages/core/src/index.ts'),
  '@whale/data': resolve('../packages/data/src/index.ts'),
  '@whale/ui': resolve('../packages/ui/src/index.tsx'),
}

/**
 * Vite 生产构建需要保留 Pages 子路径来处理 Worker 和动态资源，
 * 入口 HTML 本身使用相对地址，才能让同一份产物在本地根路径预览。
 * 只改入口 HTML，不改打包器生成的模块关系。
 */
const relativeWebEntryPlugin = () => ({
  name: 'whale-relative-web-entry',
  enforce: 'post' as const,
  transformIndexHtml(html: string) {
    return html.replaceAll('/Deepseek-EVE/', './')
  },
})

export default defineConfig(({ command }) => {
  const isBuild = command === 'build'
  return {
    // 生产构建绑定 GitHub Pages 子路径，切断本地双击与非官方根目录部署；开发模式使用根路径
    base: isBuild ? '/Deepseek-EVE/' : '/',
    plugins: [
      react(),
      obfuscatorPlugin({
        apply: 'build',
        options: {
          compact: true,
          // 放置游戏需要数十小时后台连续挂机，关闭控制流平坦化以确保 JIT 优化与 GC 内存稳定
          controlFlowFlattening: false,
          numbersToExpressions: false,
          simplify: true,
          // 字符串阵列加密：防止明文检索核心配置与字段
          stringArray: true,
          stringArrayThreshold: 0.5,
          stringArrayRotate: true,
          stringArrayShuffle: true,
          // 关闭 selfDefending，防止 Safari (JavaScriptCore) 与移动端因函数序列化差异发生误触闪退
          selfDefending: false,
        },
      }),
      releaseRightsPlugin(resolve('.')),
      relativeWebEntryPlugin(),
    ],
    worker: { plugins: () => [releaseRightsBannerPlugin()] },
    // 共享源码位于 web 外，第三方渲染依赖统一从 web 根解析，不借用桌面工作区安装。
    resolve: { alias, dedupe: ['@carbon/icons-react', 'klinecharts', 'lucide-react', 'react', 'react-dom'] },
    /** **2026-10-02 船长令**（「否则无法判断玩家当前版本」）：构建时把版本注入界面（设置页最上方那一行） */
    define: buildInfoDefine(),
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2020',
      assetsInlineLimit: 0,
      rollupOptions: {
        output: {
          /**
           * 标准法律版权声明（保留注释）：明文确立 AGPLv3 与商业许可归属
           */
          banner: `/*!
 * Great Whale Idle / 大鲸鱼-深空放置
 * Copyright (C) 2026 DanJuan (yahzj) <https://github.com/yahzj/Deepseek-EVE>. All rights reserved.
 * Licensed under GNU AGPLv3 for open-source use, and commercial licensing for proprietary use.
 * Unauthorized commercial distribution, offline repackaging, or access-control tampering is prohibited.
 */\n`,
        },
      },
    },
  }
})

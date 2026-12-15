#!/usr/bin/env node
/** 编号片段共享同一工厂作用域；跨片段依赖用函数声明。--check 不写产物。 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG = join(HERE, '..')
const OUT = join(PKG, 'lib', 'client.js')

const PARTS = [
  '00-head.js',
  '10-css.js',
  '20-shared.js',
  '30-ops.js',
  '40-archive-panel.js',
  '45-title.js',
  '50-marks.js',
  '60-rewind.js',
  '70-register.js',
]

const BANNER = [
  '/* 这份文件由 parts/build.mjs 从 parts/src/*.js 拼出来，不要直接改。 */',
  "/* 改源码 → node parts/build.mjs；lib/client.js 是唯一发布产物。 */",
  '',
].join('\n')

const body = PARTS
  .map((name) => readFileSync(join(HERE, 'src', name), 'utf8').replace(/\s+$/, '') + '\n')
  .join('\n')

const next = BANNER + body

if (process.argv.includes('--check')) {
  let current = ''
  try { current = readFileSync(OUT, 'utf8') } catch { /* 首次生成 */ }
  if (current !== next) {
    console.error('lib/client.js 与 parts/src 不一致：跑 node parts/build.mjs')
    process.exit(1)
  }
  console.log('lib/client.js 与 parts/src 一致')
} else {
  writeFileSync(OUT, next)
  const lines = next.split('\n').length
  console.log(`lib/client.js 已重建（${PARTS.length} 个片段，${lines} 行）`)
}

/** 分发同源会话路由；普通结果返回 JSON，httpError 决定失败状态码。 */

export function send(res, code, obj) {
  /* handler 可能已经写过响应头（写了没 end 也算）——再 writeHead 会抛 ERR_HTTP_HEADERS_SENT，
   * 而这里在 catch 里，异常会逃出路由，留下一个永远挂着的连接。 */
  if (res.headersSent || res.writableEnded) {
    if (!res.writableEnded) res.end()
    return
  }
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(obj))
}

export function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

const MAX_BODY_BYTES = 3 * 1024 * 1024

function readBody(req) {
  return new Promise((resolveB, rejectB) => {
    /* 按 Buffer 收集、最后一次性解码：逐 chunk `d += c` 会把跨 chunk 的多字节字符
     * 拆成 U+FFFD（中文标题最长 80 字，很容易踩到），且 d.length 数的是 UTF-16 单元不是字节。 */
    const chunks = []
    let size = 0
    let settled = false
    const fail = (err) => {
      if (settled) return
      settled = true
      rejectB(err)
      req.destroy()
    }
    req.on('data', (c) => {
      if (settled) return
      size += c.length
      /* 超限必须 reject（只 destroy 的话 'end'/'error' 都不保证触发，promise 永不 settle）。 */
      if (size > MAX_BODY_BYTES) { fail(httpError(413, 'body too large')); return }
      chunks.push(c)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      resolveB(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', (e) => {
      if (settled) return
      settled = true
      rejectB(e)
    })
  })
}

/* 同源护栏（评审修复：端点原先零校验，DNS rebinding/跨站表单可打本地写接口）。
 * 浏览器跨站请求必带 Origin；Origin.host 与请求 Host 不一致 → 拒绝。
 * 无 Origin（curl / 同机脚本）放行——部署假设仍是 loopback。 */
export function checkOrigin(req) {
  const origin = req.headers && req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === String(req.headers.host || '')
  } catch {
    return false
  }
}

async function parseJson(req) {
  const raw = await readBody(req)
  if (!raw.trim()) return {}
  /* 评审修复：JSON 语法错误是客户端错误，报 400——原先一律 500，干扰前端排障 */
  try {
    return JSON.parse(raw)
  } catch (e) {
    if (e instanceof SyntaxError) throw httpError(400, 'invalid JSON body')
    throw e
  }
}

export function mountApi(ctx, prefix, routes) {
  /* register 返回的 disposer 必须挂 Fiber（评审修复：原先丢弃——Fiber 卸载后路由泄漏，
   * 插件重载时 duplicate 报错直接 apply 失败；宿主 dsh-host-webserver 由调用方负责回收） */
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: prefix,
    handler: async (req, res) => {
      if (!checkOrigin(req)) return send(res, 403, { error: 'forbidden origin' })
      const url = new URL(req.url || '/', 'http://localhost')
      const sub = url.pathname.slice(prefix.length) || '/'
      const key = req.method + ' ' + sub
      const fn = routes[key]
      if (!fn) return send(res, 404, { error: 'not found: ' + key })
      try {
        const body = req.method === 'GET' ? {} : await parseJson(req)
        const out = await fn({ query: url.searchParams, body, req, res })
        if (!res.writableEnded) send(res, 200, out === undefined ? { ok: true } : out)
      } catch (err) {
        if (res.writableEnded) return
        const status = Number(err && err.status) || 500
        if (res.headersSent) {
          /* 响应已经开了头，补不出 JSON 了：断开比挂住好。 */
          try { res.end() } catch { /* 已断开 */ }
          return
        }
        send(res, status, { error: String(err && err.message ? err.message : err) })
      }
    },
  }))
}

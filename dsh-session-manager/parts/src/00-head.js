/** 会话管理客户端工厂；插件槽注册在 70-register.js。 */
window.__ModuleLoader__.load({
  id: 'dsh-session-manager',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const ReactDOM = require('react-dom')
    const { useEffect, useLayoutEffect, useRef, useState } = React
    const h = React.createElement
    const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal : null
    const API = '/__dsh-session-manager__'

    /* 宿主侧生成标题最多 60s（AbortSignal.timeout），这里给它三倍余量。
     * 没有超时的话，请求一旦挂住，调用方 finally 里的 busy 复位永远不跑，那一行会永久转圈。 */
    const CALL_TIMEOUT_MS = 180000

    async function api(method, path, body) {
      const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(CALL_TIMEOUT_MS)
        : undefined
      let res
      try {
        res = await fetch(API + path, {
          method,
          headers: body ? { 'content-type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
          signal,
        })
      } catch (err) {
        if (err && err.name === 'TimeoutError') throw new Error('宿主没有响应（180 秒超时）')
        if (err && err.name === 'AbortError') throw new Error('请求已取消')
        throw err
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) throw new Error(data.error || ('HTTP ' + res.status))
      return data
    }
    const host = { call: (name, args) => api('POST', '/wb/' + String(name), args || {}) }

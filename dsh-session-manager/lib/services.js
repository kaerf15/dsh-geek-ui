/**
 * 取一个可选服务：没加载就返回 null，绝不让 ctx.get 的异常冒到路由里。
 * （workspaceRegistry 是硬依赖，走 archive.js 的 workspaceOrThrow，语义不同，不在这里。）
 */
export function optionalService(ctx, name) {
  try {
    return ctx && typeof ctx.get === 'function' ? ctx.get(name) : null
  } catch {
    return null
  }
}

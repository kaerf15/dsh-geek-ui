/** 挂载会话管理 Host 路由。 */
import { mountApi } from './lib/http.js'
import { archiveApi } from './lib/archive.js'

export const name = 'dsh-session-manager'

/* webServer 是硬依赖（路由挂载点）。不做可选能力，无需 ctx.get 判空。 */
export const inject = ['webServer']

export function apply(ctx) {
  const routes = archiveApi(ctx)
  mountApi(ctx, '/__dsh-session-manager__', routes)
  console.log('[dsh-session-manager] api mounted at /__dsh-session-manager__ (' + Object.keys(routes).length + ' routes)')
}
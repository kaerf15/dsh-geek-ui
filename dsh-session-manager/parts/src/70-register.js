    function register(ctx, slot, setup) {
      const run = () => ctx.slots.inject(slot, setup)
      if (typeof ctx.effect === 'function') ctx.effect(run, 'dsh-session-manager: ' + slot)
      else run()
    }

    exports.name = 'dsh-session-manager'
    exports.inject = ['slots', 'sessions']
    exports.apply = function apply(ctx) {
      const dropStyle = mountStyle()
      if (typeof ctx.effect === 'function') ctx.effect(() => dropStyle, 'dsh-session-manager: style')

      register(ctx, 'settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: 'archive-manager', order: 40, label: '会话管理工具' },
          (u) => h(ArchiveManager, {
            useSessions: u.useSessions,
            useWorkspaces: u.useWorkspaces,
            sessions: ctx.sessions,
            uiWorkspace: () => {
              try { return ctx.get('uiWorkspace') } catch { return null }
            },
            workspaces: () => {
              try { return ctx.get('workspaces') } catch { return null }
            },
            getStatus: (id) => readStatus(ctx, id),
            getModelDirectories: () => {
              try { return ctx.get('modelDirectories') } catch { return null }
            },
          }),
        ),
      )
      register(ctx, 'settings.section.icon', () =>
        ctx.slots.register(
          { name: 'settings.section.icon', id: 'archive-manager' },
          SectionIcon,
        ),
      )
      register(ctx, 'sidebar.workspaces.session.row.action', () =>
        ctx.slots.register(
          { name: 'sidebar.workspaces.session.row.action', id: 'session-delete', order: 300 },
          (u) => h(DeleteButton, {
            sessionId: u.sessionId,
            sessions: ctx.sessions,
            workspaces: () => {
              try { return ctx.get('workspaces') } catch { return null }
            },
            uiWorkspace: () => {
              try { return ctx.get('uiWorkspace') } catch { return null }
            },
            getStatus: (id) => readStatus(ctx, id),
          }),
        ),
      )
      register(ctx, 'conversation.session.header.actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.actions',
            id: 'session-title',
            order: 30,
            inject: (sessionId) => ({ sessionId }),
          },
          (u) => h(TitleButton, {
            sessionId: u.sessionId,
            sessions: ctx.sessions,
            getModelDirectories: () => {
              try { return ctx.get('modelDirectories') } catch { return null }
            },
          }),
        ),
      )

      register(ctx, 'conversation.chat.user.before', () =>
        ctx.slots.register(
          {
            name: 'conversation.chat.user.before',
            /* 排在别的贡献（如会话分享的来源徽标）之后：它们选中时优先显示。 */
            order: 900,
            select: (owner) => (owner.kind === 'user' ? true : null),
            inject: () => ({ rewind: (args) => rewindConversation(ctx, args) }),
          },
          RewindAction,
        ),
      )

      const marks = () => installMarks(ctx)
      if (typeof ctx.effect === 'function') ctx.effect(marks, 'dsh-session-manager: marks')
      else marks()
    }

    return module.exports
  },
})

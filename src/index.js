// ---- plugin entrypoint -----------------------------------------------------

export { VERSION }

export default {
  id: ID,
  name: 'Usage Kit',
  description: 'DeepSeek peak-rate chip, OpenCode Go usage page and chip, and session-usage cost chip.',
  SessionPanel,
  register(ctx) {
    pluginCtx = ctx
    migrateLegacyStorage(ctx)
    const storedSettings = ctx.storage && typeof ctx.storage.get === 'function'
      ? ctx.storage.get(SETTINGS_KEY, null)
      : null
    $settings.set(sanitizeSettings(storedSettings))

    void fetchMeta(ctx)
    const contributions = [
      registerDeepseekRate(ctx),
      registerSessionUsage(ctx),
      ...registerOpencodeUsage(ctx)
    ]
    ctx.registerMany(contributions)
    console.error('[plugins] usage-kit loaded v' + VERSION)
  }
}

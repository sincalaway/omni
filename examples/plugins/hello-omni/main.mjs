// Sample plugin runs in a lazily forked plain-Node worker; its default export receives commands, events and capability-gated host API.
export default function activate(omni) {
  omni.commands.register('hello-ping', async () => {
    const stored = await omni.host.call('storage.get', { key: 'pings' })
    const count = (typeof stored?.value === 'number' ? stored.value : 0) + 1
    await omni.host.call('storage.set', { key: 'pings', value: count })
    // A string result is shown as-is in Omni; objects are shown as JSON.
    return count === 1 ? 'Pong! First ping.' : `Pong! ${count} pings so far.`
  })

  omni.events.on('workspace.created', async (payload) => {
    omni.log(`${payload.kind} created: ${payload.workspaceId} at ${payload.path}`)
    await omni.host.call('notifications.show', {
      title: 'Workspace created',
      body: payload.path
    })
  })

  omni.events.on('agent.status.changed', (payload) => {
    omni.log(`agent status: ${payload.state} in ${payload.workspaceId ?? 'unknown workspace'}`)
  })
}

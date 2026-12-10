export function startDeletedDraftCleanup(
  scan: () => Promise<Set<string>>,
  purge: (ids: Set<string>) => Promise<void>,
  schedule = setInterval,
) {
  const known = new Set<string>();
  let stopped = false,
    busy = false;
  async function check() {
    if (stopped || busy) return;
    busy = true;
    try {
      const live = await scan();
      if (stopped) return;
      const missing = new Set([...known].filter((id) => !live.has(id)));
      if (missing.size) {
        await purge(missing);
        for (const id of missing) known.delete(id);
      }
      for (const id of live) known.add(id);
    } catch (error) {
      console.error("[dsh-session-tree] 会话删除检查失败，保留草稿", error);
    } finally {
      busy = false;
    }
  }
  const timer = schedule(() => void check(), 5000);
  timer.unref?.();
  void check();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

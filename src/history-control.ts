export interface ActiveHistoryScan {
  id: string;
  guildId: string | null;
  channelId: string;
  controller: AbortController;
  startedAt: number;
}

const activeScans = new Map<string, ActiveHistoryScan>();
let nextId = 1;

export function registerHistoryScan(params: {
  guildId: string | null;
  channelId: string;
}): ActiveHistoryScan {
  const scan: ActiveHistoryScan = {
    id: `scan-${nextId++}`,
    guildId: params.guildId,
    channelId: params.channelId,
    controller: new AbortController(),
    startedAt: Date.now(),
  };
  activeScans.set(scan.id, scan);
  return scan;
}

export function unregisterHistoryScan(id: string): void {
  activeScans.delete(id);
}

export function stopHistoryScans(filter: {
  guildId: string | null;
  channelId?: string;
}): ActiveHistoryScan[] {
  const stopped: ActiveHistoryScan[] = [];

  for (const scan of activeScans.values()) {
    if (filter.guildId && scan.guildId !== filter.guildId) continue;
    if (filter.channelId && scan.channelId !== filter.channelId) continue;
    if (scan.controller.signal.aborted) continue;

    scan.controller.abort();
    stopped.push(scan);
  }

  return stopped;
}

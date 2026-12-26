import fs from "node:fs";
import path from "node:path";

import type { Message, TextBasedChannel } from "discord.js";

import { DISCORD_EPOCH_MS, snowflakeForTimestamp } from "./time.js";
import {
  createAbortError,
  download,
  getTwitterMediaURLs,
  getVxtwitterUrls,
  updateTimestamp,
} from "./utils.js";
import { config } from "./vars.js";

export const attachmentsPath = path.join(process.cwd(), "attachments");
if (!fs.existsSync(attachmentsPath)) fs.mkdirSync(attachmentsPath, { recursive: true });

const DOWNLOAD_CONCURRENCY = 3;
const PAGE_SIZE = 100;
const EVENT_LOOP_YIELD_INTERVAL_MS = 10;

interface MediaTarget {
  url: string;
  dest: string;
}

export interface MediaSyncOptions {
  skipExisting?: boolean;
  signal?: AbortSignal;
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      (error as { code?: unknown }).code === "ABORT_ERR")
  );
}

export interface MediaSyncStats {
  downloaded: number;
  skippedExisting: number;
  skippedTooLarge: number;
  failed: number;
}

async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const current = items[nextIndex++];
        if (current !== undefined) await worker(current);
      }
    },
  );
  await Promise.all(workers);
}

async function collectMessageTargets(
  message: Message,
  signal?: AbortSignal,
): Promise<{ targets: MediaTarget[]; failed: number }> {
  if (signal?.aborted) throw createAbortError();

  const dir = path.join(attachmentsPath, message.channelId, message.id);
  const targets = new Map<string, MediaTarget>();

  const addTarget = (url: string, fileName: string) => {
    const safeName = path.basename(fileName);
    if (!safeName) return;
    const dest = path.join(dir, safeName);
    targets.set(dest, { url, dest });
  };

  for (const attachment of message.attachments.values()) {
    addTarget(attachment.url, attachment.name);
  }

  for (const snapshot of message.messageSnapshots.values()) {
    for (const attachment of snapshot.attachments.values()) {
      addTarget(attachment.url, attachment.name);
    }
  }

  let failed = 0;

  if (config.twitter.enable) {
    for (const vxUrl of getVxtwitterUrls(message.content)) {
      try {
        const mediaURLs = await getTwitterMediaURLs(vxUrl, signal);
        for (const mediaURL of mediaURLs) {
          const url = new URL(mediaURL);
          const baseName = path.basename(url.pathname);
          const format = url.searchParams.get("format");
          addTarget(mediaURL, format ? `${baseName}.${format}` : baseName);
        }
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) throw error;
        console.error(`failed to fetch Twitter media for ${vxUrl}:`, error);
        failed++;
      }
    }
  }

  return { targets: [...targets.values()], failed };
}

export async function syncMessageMedia(
  message: Message,
  options: MediaSyncOptions = {},
): Promise<MediaSyncStats> {
  if (options.signal?.aborted) throw createAbortError();

  const { targets, failed } = await collectMessageTargets(
    message,
    options.signal,
  );
  const stats: MediaSyncStats = {
    downloaded: 0,
    skippedExisting: 0,
    skippedTooLarge: 0,
    failed,
  };

  await mapWithConcurrency(targets, DOWNLOAD_CONCURRENCY, async (target) => {
    if (options.signal?.aborted) throw createAbortError();

    try {
      const outcome = await download(target.url, target.dest, {
        skipExisting: options.skipExisting ?? true,
        signal: options.signal,
      });

      if (outcome === "downloaded") {
        stats.downloaded++;
        try {
          await updateTimestamp(target.dest, message.createdAt);
        } catch (error) {
          console.error(`failed to update timestamp for ${target.dest}:`, error);
        }
      } else if (outcome === "exists") {
        stats.skippedExisting++;
      } else {
        stats.skippedTooLarge++;
      }
    } catch (error) {
      if (options.signal?.aborted || isAbortError(error)) throw error;
      console.error(
        `failed to download ${target.url} to ${target.dest}:`,
        error,
      );
      stats.failed++;
    }
  });

  return stats;
}

export interface HistoryRangeInput {
  start?: Date;
  end?: Date;
}

export interface HistoryProgress {
  scannedMessages: number;
  skippedBotMessages: number;
  downloaded: number;
  skippedExisting: number;
  skippedTooLarge: number;
  failed: number;
  stopped: boolean;
}

export type HistoryProgressCallback = (
  progress: HistoryProgress,
) => void | Promise<void>;

export async function syncChannelHistory(
  channel: TextBasedChannel,
  range: HistoryRangeInput = {},
  onProgress?: HistoryProgressCallback,
  signal?: AbortSignal,
): Promise<HistoryProgress> {
  const progress: HistoryProgress = {
    scannedMessages: 0,
    skippedBotMessages: 0,
    downloaded: 0,
    skippedExisting: 0,
    skippedTooLarge: 0,
    failed: 0,
    stopped: false,
  };

  if (signal?.aborted) {
    progress.stopped = true;
    return progress;
  }

  if (range.end && range.end.getTime() <= DISCORD_EPOCH_MS) {
    return progress;
  }

  let cursor: string | undefined = range.end
    ? snowflakeForTimestamp(range.end.getTime())
    : undefined;
  let lastYieldAt = Date.now();

  while (true) {
    if (signal?.aborted) {
      progress.stopped = true;
      break;
    }

    const batch = await channel.messages.fetch({
      limit: PAGE_SIZE,
      cache: false,
      ...(cursor ? { before: cursor } : {}),
    });

    if (signal?.aborted) {
      progress.stopped = true;
      break;
    }

    if (batch.size === 0) break;

    const messages = [...batch.values()].sort(
      (a, b) => b.createdTimestamp - a.createdTimestamp,
    );
    let reachedStart = false;

    for (const message of messages) {
      if (signal?.aborted) {
        progress.stopped = true;
        break;
      }

      if (Date.now() - lastYieldAt >= EVENT_LOOP_YIELD_INTERVAL_MS) {
        await new Promise<void>((resolve) => setImmediate(resolve));
        lastYieldAt = Date.now();
      }

      if (range.end && message.createdTimestamp >= range.end.getTime()) {
        continue;
      }
      if (range.start && message.createdTimestamp < range.start.getTime()) {
        reachedStart = true;
        break;
      }

      progress.scannedMessages++;

      if (message.author.bot) {
        progress.skippedBotMessages++;
        await onProgress?.({ ...progress });
        continue;
      }

      try {
        const stats = await syncMessageMedia(message, {
          skipExisting: true,
          signal,
        });
        progress.downloaded += stats.downloaded;
        progress.skippedExisting += stats.skippedExisting;
        progress.skippedTooLarge += stats.skippedTooLarge;
        progress.failed += stats.failed;
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) {
          progress.stopped = true;
          break;
        }
        throw error;
      }

      await onProgress?.({ ...progress });
    }

    if (progress.stopped || reachedStart) break;

    const oldest = messages[messages.length - 1];
    if (!oldest || messages.length < PAGE_SIZE) break;
    if (cursor === oldest.id) break;
    cursor = oldest.id;
  }

  return progress;
}

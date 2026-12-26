import fs from "node:fs";
import path from "node:path";

import type { Message } from "discord.js";

import {
  download,
  getTwitterMediaURLs,
  getVxtwitterUrls,
  updateTimestamp,
} from "./utils.js";
import { config } from "./vars.js";

export const attachmentsPath = path.join(process.cwd(), "attachments");
if (!fs.existsSync(attachmentsPath)) fs.mkdirSync(attachmentsPath, { recursive: true });

const DOWNLOAD_CONCURRENCY = 3;

interface MediaTarget {
  url: string;
  dest: string;
}

export interface MediaSyncOptions {
  skipExisting?: boolean;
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
): Promise<{ targets: MediaTarget[]; failed: number }> {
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
        const mediaURLs = await getTwitterMediaURLs(vxUrl);
        for (const mediaURL of mediaURLs) {
          const url = new URL(mediaURL);
          const baseName = path.basename(url.pathname);
          const format = url.searchParams.get("format");
          addTarget(mediaURL, format ? `${baseName}.${format}` : baseName);
        }
      } catch (error) {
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
  const { targets, failed } = await collectMessageTargets(message);
  const stats: MediaSyncStats = {
    downloaded: 0,
    skippedExisting: 0,
    skippedTooLarge: 0,
    failed,
  };

  await mapWithConcurrency(targets, DOWNLOAD_CONCURRENCY, async (target) => {
    try {
      const outcome = await download(target.url, target.dest, {
        skipExisting: options.skipExisting ?? true,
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
      console.error(
        `failed to download ${target.url} to ${target.dest}:`,
        error,
      );
      stats.failed++;
    }
  });

  return stats;
}

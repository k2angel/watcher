import fs from "node:fs";
import { rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { type Channel, EmbedBuilder } from "discord.js";

import { config, pkg } from "./vars.js";

export type DownloadOutcome = "downloaded" | "exists" | "too_large";

export interface DownloadOptions {
  skipExisting?: boolean;
  signal?: AbortSignal;
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function embedTemplate(title: string): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setFooter({
      text: `${pkg.name} v${pkg.version}`,
      iconURL: "https://github.com/identicons/k2angel.png",
    })
    .setTimestamp();
  return embed;
}

export async function download(
  url: string,
  dest: string,
  options: DownloadOptions = {},
): Promise<DownloadOutcome> {
  if (options.signal?.aborted) throw createAbortError();

  if (options.skipExisting) {
    try {
      const existing = await stat(dest);
      if (existing.isFile() && existing.size > 0) return "exists";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  if (options.signal?.aborted) throw createAbortError();

  const res = await fetch(url, { signal: options.signal });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.statusText}`);

  const contentLength = res.headers.get("Content-Length");
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (
      Number.isFinite(length) &&
      length / (1024 * 1024) > config.sizeLimit
    ) {
      await res.body?.cancel().catch(() => {});
      return "too_large";
    }
  }

  if (!res.body) throw new Error(`Failed to fetch ${url}: empty body`);

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    await pipeline(
      Readable.fromWeb(res.body as import("node:stream/web").ReadableStream),
      fs.createWriteStream(dest),
      { signal: options.signal },
    );
  } catch (error) {
    if (options.skipExisting) {
      await rm(dest, { force: true }).catch(() => {});
    }
    throw error;
  }

  const domain = new URL(url).hostname;
  const relativePath = path.relative(process.cwd(), dest);
  console.log(`saved > ${domain} to "${relativePath}"`);
  return "downloaded";
}

export async function getTwitterMediaURLs(
  url: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.statusText}`);

  const data = (await res.json()) as { mediaURLs?: unknown };
  if (!Array.isArray(data.mediaURLs)) return [];
  return data.mediaURLs.filter((value): value is string => typeof value === "string");
}

export function getVxtwitterUrls(text: string): string[] {
  const urlPattern =
    /https?:\/\/(?:x\.com|twitter\.com|vxtwitter\.com)\/([a-zA-Z0-9_]{1,15})\/status\/(\d+)/gm;
  return Array.from(
    text.matchAll(urlPattern),
    (m) => `https://api.vxtwitter.com/${m[1]}/status/${m[2]}`,
  );
}

export async function updateTimestamp(
  dest: string,
  mtime: Date | number,
): Promise<void> {
  if (!fs.existsSync(dest)) return;

  const s = await stat(dest);
  await utimes(dest, s.atime, mtime);
  const relativePath = path.relative(process.cwd(), dest);
  const mtimeMs = mtime instanceof Date ? mtime.getTime() : mtime;
  console.log(
    `update timestamp "${relativePath}" > ${s.mtime.getTime()} to ${mtimeMs}`,
  );
}

type SendableChannel = Extract<Channel, { send: (...args: never[]) => unknown }>;

export function isSendableChannel(
  channel: Channel | null | undefined,
): channel is SendableChannel {
  return (
    !!channel &&
    typeof (channel as { send?: unknown }).send === "function"
  );
}

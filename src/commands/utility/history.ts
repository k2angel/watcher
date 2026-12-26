import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type TextBasedChannel,
} from "discord.js";

import {
  registerHistoryScan,
  unregisterHistoryScan,
} from "../../history-control.js";
import { syncChannelHistory, type HistoryProgress } from "../../media.js";
import { getConfiguredTimeZone, resolveHistoryRange } from "../../time.js";

const PROGRESS_UPDATE_INTERVAL_MS = 3000;

export const data = new SlashCommandBuilder()
  .setName("history")
  .setDescription("Search channel history and download missing files")
  .addStringOption((option) =>
    option
      .setName("channel")
      .setDescription("Channel ID to scan (defaults to this channel)")
      .setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("date")
      .setDescription("Single day to scan (YYYY-MM-DD)")
      .setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("from")
      .setDescription("Scan from this date back to the oldest (YYYY-MM-DD)")
      .setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("to")
      .setDescription("Scan from the latest back to this date (YYYY-MM-DD)")
      .setRequired(false),
  );

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function formatProgress(
  progress: HistoryProgress,
  channelId: string,
  rangeLabel: string,
  elapsedMs: number,
): string {
  return [
    `Scanning history of <#${channelId}> (${rangeLabel})...`,
    `Elapsed: ${formatDuration(elapsedMs)}`,
    `Messages scanned: ${progress.scannedMessages} (bot messages skipped: ${progress.skippedBotMessages})`,
    `Downloaded: ${progress.downloaded}`,
    `Already downloaded: ${progress.skippedExisting}`,
    `Skipped by size limit: ${progress.skippedTooLarge}`,
    `Failed: ${progress.failed}`,
  ].join("\n");
}

async function editReplySafely(
  interaction: ChatInputCommandInteraction,
  content: string,
): Promise<void> {
  try {
    await interaction.editReply(content);
  } catch (error) {
    console.error("failed to edit history reply:", error);
  }
}

export async function execute(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  await interaction.deferReply();

  const channelIdOption = interaction.options.getString("channel")?.trim();
  let selectedChannel: TextBasedChannel | null = null;

  if (channelIdOption) {
    if (!/^\d+$/.test(channelIdOption)) {
      await editReplySafely(
        interaction,
        "The channel option must be a channel ID.",
      );
      return;
    }

    const cached =
      interaction.guild?.channels.resolve(channelIdOption) ??
      interaction.client.channels.cache.get(channelIdOption);
    const resolved =
      cached ??
      (interaction.guild
        ? await interaction.guild.channels.fetch(channelIdOption).catch(() => null)
        : await interaction.client.channels.fetch(channelIdOption).catch(() => null));
    if (resolved?.isTextBased()) selectedChannel = resolved;
  } else if (interaction.channel?.isTextBased()) {
    selectedChannel = interaction.channel;
  }

  if (!selectedChannel) {
    await editReplySafely(
      interaction,
      channelIdOption
        ? `Text channel not found: ${channelIdOption}`
        : "Please specify a channel ID or run this in a text channel.",
    );
    return;
  }

  let timeZone: string;
  let range: ReturnType<typeof resolveHistoryRange>;
  try {
    timeZone = getConfiguredTimeZone();
    range = resolveHistoryRange(
      {
        date: interaction.options.getString("date"),
        from: interaction.options.getString("from"),
        to: interaction.options.getString("to"),
      },
      timeZone,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await editReplySafely(interaction, message);
    return;
  }

  const scan = registerHistoryScan({
    guildId: interaction.guildId ?? null,
    channelId: selectedChannel.id,
  });

  console.log(
    `[history] start channel=${selectedChannel.id} range=${range.label} timezone=${timeZone} start=${range.start?.toISOString() ?? "oldest"} end=${range.end?.toISOString() ?? "latest"}`,
  );

  const startedAt = Date.now();
  let lastUpdate = 0;

  const onProgress = async (progress: HistoryProgress) => {
    const now = Date.now();
    if (now - lastUpdate < PROGRESS_UPDATE_INTERVAL_MS) return;
    lastUpdate = now;
    const elapsedMs = now - startedAt;
    console.log(
      `[history] progress channel=${selectedChannel.id} scanned=${progress.scannedMessages} botSkipped=${progress.skippedBotMessages} downloaded=${progress.downloaded} existing=${progress.skippedExisting} tooLarge=${progress.skippedTooLarge} failed=${progress.failed} elapsed=${formatDuration(elapsedMs)}`,
    );
    await editReplySafely(
      interaction,
      formatProgress(
        progress,
        selectedChannel.id,
        range.label,
        elapsedMs,
      ),
    );
  };

  try {
    const result = await syncChannelHistory(
      selectedChannel,
      { start: range.start, end: range.end },
      onProgress,
      scan.controller.signal,
    );
    const elapsed = Date.now() - startedAt;
    const summary = [
      result.stopped ? "History scan stopped" : "History scan complete",
      `Channel: <#${selectedChannel.id}>`,
      `Range: ${range.label} (timezone: ${timeZone})`,
      `Elapsed: ${formatDuration(elapsed)}`,
      `Messages scanned: ${result.scannedMessages} (bot messages skipped: ${result.skippedBotMessages})`,
      `Downloaded: ${result.downloaded}`,
      `Already downloaded: ${result.skippedExisting}`,
      `Skipped by size limit: ${result.skippedTooLarge}`,
      `Failed: ${result.failed}`,
    ].join("\n");
    console.log(
      `[history] ${result.stopped ? "stopped" : "complete"} channel=${selectedChannel.id} range=${range.label} scanned=${result.scannedMessages} botSkipped=${result.skippedBotMessages} downloaded=${result.downloaded} existing=${result.skippedExisting} tooLarge=${result.skippedTooLarge} failed=${result.failed} elapsed=${formatDuration(elapsed)}`,
    );
    await editReplySafely(interaction, summary);
  } catch (error) {
    console.error(`[history] failed channel=${selectedChannel.id}`, error);
    const message = error instanceof Error ? error.message : String(error);
    await editReplySafely(interaction, `History scan failed: ${message}`);
  } finally {
    unregisterHistoryScan(scan.id);
  }
}

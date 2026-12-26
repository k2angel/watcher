import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import { stopHistoryScans } from "../../history-control.js";

export const data = new SlashCommandBuilder()
  .setName("history_stop")
  .setDescription("Stop running history scans")
  .addStringOption((option) =>
    option
      .setName("channel")
      .setDescription("Channel ID to stop (defaults to all active scans)")
      .setRequired(false),
  );

export async function execute(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const channelId = interaction.options.getString("channel")?.trim();

  if (channelId && !/^\d+$/.test(channelId)) {
    await interaction.reply("The channel option must be a channel ID.");
    return;
  }

  const stopped = stopHistoryScans({
    guildId: interaction.guildId ?? null,
    channelId: channelId || undefined,
  });

  if (stopped.length === 0) {
    await interaction.reply(
      channelId
        ? `No active history scan for <#${channelId}>.`
        : "No active history scans.",
    );
    return;
  }

  const channels = [...new Set(stopped.map((scan) => scan.channelId))];
  const channelList = channels.map((id) => `<#${id}>`).join(", ");
  console.log(
    `[history_stop] stopped=${stopped.length} channels=${channels.join(",")} by=${interaction.user.id}`,
  );
  await interaction.reply(
    `Stopped ${stopped.length} history scan(s): ${channelList}`,
  );
}

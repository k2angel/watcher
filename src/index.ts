import path from "node:path";

import {
  ActivityType,
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  version,
  APIVersion,
} from "discord.js";

import { loadCommands, type Command } from "./command-loader.js";
import { attachmentsPath, syncMessageMedia } from "./media.js";
import {
  download,
  embedTemplate,
  isSendableChannel,
} from "./utils.js";
import { config, pkg } from "./vars.js";

interface WatcherClient extends Client {
  commands: Collection<string, Command>;
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [
    Partials.User,
    Partials.GuildMember,
    Partials.Channel,
    Partials.Message,
    Partials.Reaction,
  ],
}) as WatcherClient;

client.commands = new Collection();

for (const command of await loadCommands()) {
  client.commands.set(command.data.name, command);
}

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Ready! Logged in as ${readyClient.user.tag}`);
  const channel = readyClient.channels.cache.get(config.adminChannel);
  const message = `${pkg.name} v${pkg.version} has launched`;
  if (isSendableChannel(channel)) {
    channel.send(message);
    console.log(
      `${channel.id} @${readyClient.user.tag}(${readyClient.user.id}) > ${message}`,
    );
  } else {
    console.error(`admin channel ${config.adminChannel} is not sendable`);
  }
  readyClient.user.setActivity("discord.js", { type: ActivityType.Playing });
  console.log("set activity > discord.js Playing...");
  console.log(
    `${process.platform}/${process.arch} / node@${process.version} / discord.js ${version} (API v${APIVersion})`,
  );
  console.log(`------------- ${pkg.name} v${pkg.version} -------------`);

  if (config.profile.users.length) {
    config.profile.users.forEach(async (userId) => {
      const user = await readyClient.users.fetch(userId);
      console.log(`fetched user > @${user.username}(${user.id})`);
    });
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  console.log(interaction);
  const command = client.commands.get(interaction.commandName);

  if (!command) {
    console.error(`No command matching ${interaction.commandName} was found.`);
    return;
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    console.error(error);
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
    if (code === 10062 || code === 40060) {
      console.error(
        `Skipping interaction error response for ${interaction.id} (code ${code})`,
      );
      return;
    }
    try {
      const content = "There was an error while executing this command!";
      if (interaction.deferred) {
        await interaction.editReply({ content });
      } else if (interaction.replied) {
        await interaction.followUp({
          content,
          flags: MessageFlags.Ephemeral,
        });
      } else {
        await interaction.reply({
          content,
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch (responseError) {
      console.error("Failed to send interaction error response:", responseError);
    }
  }
});

client.on(Events.UserUpdate, async (oldUser, newUser) => {
  if (!config.profile.users.includes(oldUser.id)) return;

  const channelId = config.profile.sendChannel || config.adminChannel;
  const channel = client.channels.cache.get(channelId);

  if (!isSendableChannel(channel)) {
    console.error(`profile send channel ${channelId} is not sendable`);
    return;
  }

  if (config.profile.username && oldUser.username != newUser.username) {
    console.log(
      `updated username > @${oldUser.username} to @${newUser.username}`,
    );
    const embed = embedTemplate(
      `${oldUser.username} changes username`,
    ).setDescription(
      "old\n" +
        "```\n" +
        oldUser.username +
        "\n```\n" +
        "new\n" +
        "```\n" +
        newUser.username +
        "\n```",
    );
    await channel.send({ embeds: [embed] });

    if (config.debug) console.log(embed);
    console.log(
      `${channel.id} @${client.user?.tag}(${client.user?.id}) > [EMBED]`,
    );
  }

  if (
    config.profile.displayName &&
    oldUser.displayName != newUser.displayName
  ) {
    console.log(
      `updated displayName @${oldUser.username} > ${oldUser.displayName} to ${newUser.displayName}`,
    );
    const embed = embedTemplate(
      `${oldUser.username} changed displayName`,
    ).setDescription(
      "old\n" +
        "```\n" +
        oldUser.displayName +
        "\n```\n" +
        "new\n" +
        "```\n" +
        newUser.displayName +
        "\n```",
    );
    await channel.send({ embeds: [embed] });

    if (config.debug) console.log(embed);
    console.log(
      `${channel.id} @${client.user?.tag}(${client.user?.id}) > [EMBED]`,
    );
  }

  if (config.profile.avatar && oldUser.avatar != newUser.avatar) {
    console.log(
      `updated avatar @${oldUser.username}(${oldUser.id}) > ${oldUser.avatar} to ${newUser.avatar}`,
    );
    const url = newUser.displayAvatarURL({ size: 4096 });
    const embed = embedTemplate(`${oldUser.username} changes avatar`).setImage(
      url,
    );
    await channel.send({ embeds: [embed] });

    if (config.debug) console.log(embed);
    console.log(
      `${channel.id} @${client.user?.tag}(${client.user?.id}) > [EMBED]`,
    );

    if (newUser.avatar) {
      const urlPath = new URL(url).pathname;
      const fileName = path.basename(urlPath);
      const dest = path.join(attachmentsPath, "avatars", newUser.id, fileName);
      await download(url, dest);
    }
  }
});

client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot) return;
  if (!msg.guild) return;
  if (
    !(
      config.guilds.includes(msg.guild.id) ||
      config.channels.includes(msg.channel.id)
    )
  )
    return;

  if (config.debug) console.log(msg);
  console.log(
    `${msg.channel.id} @${msg.author.username}(${msg.author.id}) > ${msg.content}`,
  );

  await syncMessageMedia(msg, { skipExisting: true });
});

client.login(config.token);

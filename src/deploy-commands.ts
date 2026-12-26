import { REST, Routes } from "discord.js";

import { loadCommands } from "./command-loader.js";
import { config } from "./vars.js";

const commands = (await loadCommands()).map((command) =>
  command.data.toJSON(),
);

const rest = new REST().setToken(config.token);

try {
  console.log(
    `Started refreshing ${commands.length} application (/) commands.`,
  );

  const data = (await rest.put(
    Routes.applicationGuildCommands(config.clientId, config.guildId),
    { body: commands },
  )) as unknown[];

  console.log(
    `Successfully reloaded ${data.length} application (/) commands.`,
  );
} catch (error) {
  console.error(error);
}

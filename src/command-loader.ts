import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

export interface Command {
  data: SlashCommandBuilder;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

export async function loadCommands(): Promise<Command[]> {
  const commandsPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "commands",
  );
  const commandFolders = fs
    .readdirSync(commandsPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const commands: Command[] = [];

  for (const folder of commandFolders) {
    const folderPath = path.join(commandsPath, folder);
    const commandFiles = fs
      .readdirSync(folderPath)
      .filter(
        (file) =>
          (file.endsWith(".js") || file.endsWith(".ts")) &&
          !file.endsWith(".d.ts"),
      )
      .sort();

    for (const file of commandFiles) {
      const filePath = path.join(folderPath, file);
      const module = (await import(pathToFileURL(filePath).href)) as Partial<Command>;
      if (module.data && typeof module.data.name === "string" && module.execute) {
        commands.push(module as Command);
      } else {
        console.log(
          `[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`,
        );
      }
    }
  }

  return commands;
}

import fs from "node:fs";
import path from "node:path";

export interface Config {
  token: string;
  clientId: string;
  guildId: string;
  admin: string;
  adminChannel: string;
  debug: boolean;
  sizeLimit: number;
  guilds: string[];
  channels: string[];
  profile: {
    username: boolean;
    displayName: boolean;
    avatar: boolean;
    users: string[];
    sendChannel: string;
  };
  twitter: {
    enable: boolean;
  };
}

interface RawConfig extends Omit<Config, "sizeLimit"> {
  sizeLimit?: number | string;
}

function loadConfig(): Config {
  const configPath = path.join(process.cwd(), "config.json");
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as RawConfig;
  const sizeLimit = Number(raw.sizeLimit ?? 0);

  return {
    ...raw,
    sizeLimit: Number.isFinite(sizeLimit) ? sizeLimit : 0,
  };
}

const pkg = { name: "watcher", version: "1.2.0" } as const;

const config = loadConfig();

export { config, pkg };

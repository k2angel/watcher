export const DISCORD_EPOCH_MS = 1420070400000;

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function getConfiguredTimeZone(): string {
  const raw = process.env.TZ?.trim();
  if (!raw) return "UTC";
  const timeZone = raw.startsWith(":") ? raw.slice(1) : raw;

  try {
    getFormatter(timeZone);
  } catch {
    throw new Error(`Invalid TZ environment variable: ${raw}`);
  }
  return timeZone;
}

function getOffsetMs(date: Date, timeZone: string): number {
  const parts = getFormatter(timeZone).formatToParts(date);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }

  let hour = Number(values.hour);
  if (hour === 24) hour = 0;

  const asUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    hour,
    Number(values.minute),
    Number(values.second),
  );
  const dateSeconds = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - dateSeconds;
}

function zonedMidnight(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): Date {
  const normalized = new Date(Date.UTC(year, month - 1, day));
  const y = normalized.getUTCFullYear();
  const m = normalized.getUTCMonth() + 1;
  const d = normalized.getUTCDate();

  const localAsUtc = Date.UTC(y, m - 1, d);
  if (timeZone === "UTC") return new Date(localAsUtc);

  const firstGuess = localAsUtc - getOffsetMs(new Date(localAsUtc), timeZone);
  return new Date(localAsUtc - getOffsetMs(new Date(firstGuess), timeZone));
}

function parseDateParts(input: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (!match) throw new Error(`Invalid date "${input}" (expected YYYY-MM-DD)`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date "${input}"`);
  }

  return { year, month, day };
}

export interface DayRange {
  start: Date;
  end: Date;
}

export function resolveDayRange(input: string, timeZone: string): DayRange {
  const { year, month, day } = parseDateParts(input);
  return {
    start: zonedMidnight(year, month, day, timeZone),
    end: zonedMidnight(year, month, day + 1, timeZone),
  };
}

export interface HistoryDateOptions {
  date?: string | null;
  from?: string | null;
  to?: string | null;
}

export interface HistoryRange {
  start?: Date;
  end?: Date;
  label: string;
}

export function resolveHistoryRange(
  options: HistoryDateOptions,
  timeZone: string,
): HistoryRange {
  const date = options.date?.trim() || undefined;
  const from = options.from?.trim() || undefined;
  const to = options.to?.trim() || undefined;

  if (date && (from || to)) {
    throw new Error("Use either date, or from/to, not both");
  }

  if (date) {
    const day = resolveDayRange(date, timeZone);
    return { start: day.start, end: day.end, label: date };
  }

  if (from && to) {
    const fromDay = resolveDayRange(from, timeZone);
    const toDay = resolveDayRange(to, timeZone);
    if (fromDay.start.getTime() >= toDay.end.getTime()) {
      throw new Error("from must be on or before to");
    }
    return {
      start: fromDay.start,
      end: toDay.end,
      label: `${from} .. ${to}`,
    };
  }

  if (from) {
    const day = resolveDayRange(from, timeZone);
    return {
      end: day.end,
      label: `${from} .. oldest`,
    };
  }

  if (to) {
    const day = resolveDayRange(to, timeZone);
    return {
      start: day.start,
      label: `latest .. ${to}`,
    };
  }

  return { label: "all history" };
}

export function snowflakeForTimestamp(timestampMs: number): string {
  const timestamp = BigInt(Math.trunc(timestampMs));
  const epoch = BigInt(DISCORD_EPOCH_MS);
  if (timestamp <= epoch) return "0";
  return ((timestamp - epoch) << 22n).toString();
}

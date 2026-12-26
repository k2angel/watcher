# watcher
discord media downloader and profile monitor

## setup
```
cp config.example.json config.json
vim config.json
npm install
npm run build
npm run deploy
```

## development
```
cp config.example.json config.json
npm install
npm run deploy:dev
npm run dev
```

## usage
```
docker pull ghcr.io/k2angel/watcher:latest
docker run \
    --userns=keep-id \
    -e TZ=Asia/Tokyo \
    -v ./config.json:/app/config.json:ro \
    -v ./attachments:/app/attachments:rw \
    ghcr.io/k2angel/watcher:latest
```

The `TZ` environment variable (IANA timezone name, e.g. `Asia/Tokyo`) controls
how dates are interpreted by the `/history` command. Defaults to `UTC` when unset.

## commands
- `/history [channel_id] [date] [from] [to]`
  - Scan a channel's history and download files that have not been downloaded yet.
  - `channel_id`: channel ID to scan (defaults to the current channel).
  - `date` (`YYYY-MM-DD`): scan a single day.
  - `from` only (`YYYY-MM-DD`): scan from that date back to the oldest message.
  - `to` only (`YYYY-MM-DD`): scan from the latest message back to that date.
  - `from` and `to`: scan the inclusive range from `from` to `to`, newest to oldest.
  - No date options: scan the entire channel history.
  - Works with attachments, message snapshots, and Twitter media (when enabled).
  - Bot messages are skipped.
  - Existing files under `attachments/<channelId>/<messageId>/` are not re-downloaded,
    so the command can be safely re-run to resume or fill in missing files.
  - The bot needs View Channel and Read Message History permissions in the target channel.
- `/history_stop [channel_id]`
  - Stop running history scan(s). With `channel_id`, stop only scans for that channel in
    the current guild; without it, stop all active history scans in the guild.

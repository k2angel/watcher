# watcher
discord media downloader and profile monitor

## setup
```
cp config.example.json config.json
vim config.json
```

## usage
```
docker pull ghcr.io/k2angel/watcher:latest
docker run \
    --userns=keep-id \
    -v ./config.json:/app/config.json:ro \
    -v ./attachments:/app/attachments:rw \
    ghcr.io/k2angel/watcher:latest
```


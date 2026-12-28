# Always-on-top window button

An always-on-top titlebar button for the DeepSeek Harness Windows desktop client.

## Features

- Sits to the left of the native minimize/maximize/close controls, at the right end of the titlebar.
- Click once to pin the main window above other windows; click again to unpin.
- Uses the host theme tokens for hover, focus, and active states; supports keyboard operation and localized labels.
- Hides itself in regular browsers and native fullscreen, and repositions with the titlebar controls on resize.

![Unpinned and pinned titlebar states](./docs/titlebar-preview.png)

## Files

- [index.js](./index.js): authenticated loopback endpoints for reading and toggling the window's topmost state.
- [client.js](./client.js): the `shell.overlay` titlebar control.

See [docs/DETAIL.md](./docs/DETAIL.md) for behavior and implementation notes. 中文说明见 [README.zh.md](./README.zh.md).

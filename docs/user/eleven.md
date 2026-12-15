# Eleven and CodeGraph in this fork

This fork bundles two tools with T3 Code:

- **Eleven** — the agent-first reverse-engineering app for binaries and apps. On macOS desktop builds it ships inside the app bundle and opens in its own native window.
- **CodeGraph** — a local code knowledge graph. Every agent thread gets its `codegraph_explore` MCP tool automatically.

## Open in Eleven

Right-click a file link in a thread and choose **Open in Eleven**. The file opens in Eleven on this computer. When a thread uses a remote environment, the item is hidden: Eleven only opens local files.

Resolution order: `$T3_ELEVEN_BIN`, the copy bundled with the desktop app, a development build in `vendor/eleven`, then `/Applications/Eleven.app`.

The Eleven source is the `vendor/eleven` submodule. Clone with submodules the first time:

```bash
git submodule update --init vendor/eleven
```

Without the submodule initialized, desktop builds skip Eleven and everything else works as before.

## Extending both, live

Both apps hot-reload. You do not need to rebuild or reinstall to see changes while you work:

- **Eleven changes:** run `vp run dev:eleven` (or the **Eleven (dev)** action in this repo's `t3.json`). Eleven opens with hot reload: edit anything under `vendor/eleven/app` and the window updates. **Open in Eleven** from a dev desktop build picks the development build up automatically.
- **T3 web changes:** run `vp run dev:web`, then paste its **Local** URL into **View → Use Custom Frontend…** in the desktop app you already have open. The installed app hot-reloads this fork's web UI against its existing environments — see [Custom frontends](./custom-frontends.md).
- **T3 server changes:** run `vp run dev`. It uses an isolated, seeded data directory (never your live `~/.t3/userdata`) and prints its ports at startup.
- **Packaged builds** pick everything up the next time the desktop artifact is built; on macOS that build also compiles the current `vendor/eleven` into the bundle.

## CodeGraph per project

The MCP server is bundled, but each project's index is yours to create once:

```bash
codegraph init
```

After that the graph stays in sync as code changes, and agents answer structure questions with one `codegraph_explore` call instead of crawling files. To turn the bundled server off, set `T3_CODEGRAPH_BIN=` (empty) in the server's environment, or configure your own MCP server named `codegraph`.

## Skills

The `leanrea-zword` skill in this repo's `skills/` folder teaches agents the fast workflow across both tools: plain-CLI recon first, then CodeGraph for source structure or zword/Eleven for binaries, with evidence marked seen, inferred, or unknown. Copy it into your agent's skills folder to use it in any project.

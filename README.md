# TTRPG tools

Tools for running online tabletop RPG sessions. Two projects live side by side:

| Folder | What it is | Status |
|---|---|---|
| [launcher/](launcher/) | **RPG Session Launcher.** A command-line tool that starts a game's applications and pages (OBS, Chromium, Discord, VDO.Ninja links) and hands out player invitations. | MVP built, not yet used in a real session |
| [web/](web/) | **TTRPG Web Table.** A static web app on top of VDO.Ninja: a GM console and a player page with a shared board, dice and music. | Working implementation |

The two can be used together (the launcher opens the web tool's GM console)
or apart.

## Docs

Start with the [shared reading guide for the GM, Claude and Codex](web/codex-docs/README.md) for current decisions and the wish register.

- [launcher/docs/PRD.md](launcher/docs/PRD.md): launcher requirements; its §17 records the decisions made.
- [launcher/README.md](launcher/README.md): installing, using and extending the launcher.
- [web/docs/PRD.md](web/docs/PRD.md): web tool requirements and delivery order.

## Layout

```text
flake.nix, flake.lock   Nix flake (currently builds the launcher)
launcher/               the launcher: Python package, tests, examples, Nix files, docs
web/                    the web tool: app, original docs and separate Codex notes
presets/                your private game and machine presets (git-ignored, its own repository)
```

The launcher's commands are unchanged; see its README. For development run
`nix develop` at the repository root, then work inside `launcher/`.

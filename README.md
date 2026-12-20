# TTRPG tools

Tools for running online tabletop RPG sessions. Two projects live side by side:

| Folder | What it is | Status |
|---|---|---|
| [launcher/](launcher/) | **RPG Session Launcher.** A command-line tool that starts a game's applications and pages (OBS, Chromium, Discord, VDO.Ninja links) and hands out player invitations. | MVP built, not yet used in a real session |
| [web/](web/) | **TTRPG.Ninja** uses the VDO.Ninja SDK for a browser table with a shared board, dice, music and OBS outputs. | Working implementation |

The two can be used together (the launcher opens the web tool's GM console)
or apart.

Use [TTRPG.Ninja](https://ttrpg-ninja.pages.dev/) for games and the
[test table](https://test.ttrpg-ninja.pages.dev/) for rehearsals with disposable
data. See [hosting and releases](web/codex-docs/hosting.md) for how to publish a change.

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

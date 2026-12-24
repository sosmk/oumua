# OUMUA Studio Desktop

Studio Desktop is OUMUA Studio as an app for macOS, Windows and Linux. It uses the same editor and compiler as Web Studio, but your projects are folders on your computer and everything local works without an internet connection.

## Install

See [Install OUMUA](#/getting-started/install) and the [downloads page](/downloads/).

## First start

A short welcome tour explains the basics, offers to create your first project from a template, and lets you connect your OUMUA account (optional). Projects are created in `Documents/OUMUA Projects`. Use **Open folder** to work on an existing OUMUA project anywhere on your disk (it must contain an `oumua.toml`).

## What works offline

Editing with completion and diagnostics, running, testing, debugging, profiling, the integrated terminal, Git, and already-installed packages. Programs run in separate processes with time and memory limits; on Linux they also run in their own user, network and process namespaces when the system allows it.

## Integrated terminal

**View → Terminal** (Ctrl+`) opens your shell in the project folder, for the `oumua` CLI, `git` and your own tools. It's line-based: you type a command and see its output. Full-screen terminal programs (editors, `top`) aren't supported yet.

## Source control

The **Source control** view uses the `git` installed on your computer:

- initialize a repository, see changed files and diffs
- commit all changes with a message
- create and switch branches
- pull (fast-forward only), push and fetch with the remotes and credentials already configured for git

Studio never asks for your Git password; set up SSH keys or a credential helper as you would for any git client.

## Connecting your account

**Account → Connect**: enter your server's address and an API key created on the website under **Account → API keys**. Studio stores the key encrypted with your system's keychain (macOS Keychain, Windows DPAPI, or libsecret on Linux). If no keychain is available, it stores it in a file only your user can read, and tells you so. The key is never shown to web pages.

Once connected:

- **Cloud view** — deploy the open project, see app status, open logs and deployment history, roll back, edit environment variables, add secrets, run workflows
- **Marketplace packages** — **Packages: add package** installs into `oumua_modules/` and updates `oumua.lock`
- **AI assistant** — uses the AI you connected, or your account's assistant and plan allowance if you haven't
- **Project sync** — explicit **Push** and **Pull** between this folder and a project in your account. If both copies changed the same file since the last sync, Studio lists the conflicts and asks before overwriting anything.

## Connecting an AI

Click **Connect AI** in the top bar to run your AI tasks and agents with a real model and to turn on the AI assistant. You can use a free model on your own computer or your own API key. See [Providers and configuration](#/ai/providers).

## Updates

Studio checks the release list on GitHub (or on your connected server) when it starts (and from **Help → Check for Updates**) and tells you when a newer version is available, with a link to the downloads page. It doesn't install updates silently.

## Where things are stored

| | macOS | Windows | Linux |
|---|---|---|---|
| Projects | `~/Documents/OUMUA Projects` | `Documents\OUMUA Projects` | `~/Documents/OUMUA Projects` |
| Settings, connection, sync state | `~/Library/Application Support/OUMUA Studio` | `%APPDATA%\OUMUA Studio` | `~/.config/OUMUA Studio` |

Deleting a project from Studio moves its folder to a `trash` folder inside the settings folder; it doesn't erase it.

## Security

- The app's window only loads its own local server; links to other sites open in your browser.
- The local server listens on `127.0.0.1` only and requires a per-launch secret token.
- The page has no direct access to Node.js; a minimal bridge offers only a folder picker and notifications.
- Programs you run can't write files or start processes; the terminal is your own shell with your own permissions.

## Without the desktop app

From a source checkout, `npm run studio:local` starts the same local server and opens Studio in your browser.

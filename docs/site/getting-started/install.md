# Install OUMUA

There are three ways to use OUMUA. You can combine them.

## Option 1: OUMUA Studio Desktop

The desktop app includes the compiler and the whole toolchain. Download it from the [downloads page](/downloads/), which lists only installers that have been published for the current release, with their SHA-256 checksums.

| System | Installer | Notes |
|---|---|---|
| macOS 12+ (Apple silicon or Intel) | `.dmg` | Open the disk image and drag **OUMUA Studio** to Applications. |
| Windows 10 1809+ (x64 or ARM64) | `.exe` | Run the installer; you can choose the install folder. |
| Linux (x64) | `.AppImage` or `.deb` | AppImage: `chmod +x OUMUA-Studio-*.AppImage` and run it. Debian/Ubuntu: `sudo apt install ./OUMUA-Studio-*.deb`. |

**About code signing.** Installers are signed (Windows) and signed and notarized (macOS) only when the downloads page says so. An unsigned macOS app is blocked by Gatekeeper: you would have to right-click it, choose **Open**, and confirm. Windows SmartScreen warns about unsigned installers. If you're unsure, check the file's SHA-256 checksum against the downloads page first:

```sh
shasum -a 256 OUMUA-Studio-1.0.0-mac-arm64.dmg      # macOS / Linux
Get-FileHash OUMUA-Studio-1.0.0-win-x64.exe          # Windows PowerShell
```

On first start Studio shows a short welcome tour and creates a projects folder (`Documents/OUMUA Projects`). See [Studio Desktop](#/platform/studio-desktop).

## Option 2: Web Studio and the Playground

Nothing to install. Open [Web Studio](/studio/) or the [Playground](/playground/) in a current version of Chrome, Edge, Firefox or Safari. Running code needs a free account.

## Option 3: the command-line toolchain

The CLI runs anywhere Node.js 22.5 or newer runs.

1. Install Node.js from [nodejs.org](https://nodejs.org) and check it: `node --version`.
2. Get the OUMUA source archive (from the downloads page or the repository) and extract it.
3. In a terminal in that folder:

```sh
npm install        # build tools only; OUMUA has no runtime dependencies
npm run build
npm link           # optional: puts the `oumua` command on your PATH
oumua version
oumua doctor       # checks your environment and AI provider configuration
```

Without `npm link`, run `node dist/src/cli.js <command>` from that folder, or use `bin/oumua`.

You can also start the desktop Studio experience in your browser from the same folder with `npm run studio:local`.

## Uninstall

- **macOS:** drag OUMUA Studio from Applications to the Trash. Settings are in `~/Library/Application Support/OUMUA Studio`.
- **Windows:** Settings → Apps → OUMUA Studio → Uninstall. Settings are in `%APPDATA%\OUMUA Studio`.
- **Linux:** delete the AppImage, or `sudo apt remove oumua-studio`. Settings are in `~/.config/oumua-studio` (or the folder Electron chooses for your distribution).

Your projects folder is never deleted by an uninstall.

# Downloads

The [downloads page](/downloads/) lists every published OUMUA Studio installer for macOS, Windows and Linux with its version, size, SHA-256 checksum, signing status and release notes. Only files that actually exist on the server — and whose checksum still matches — are shown.

If no installer is listed for your system, use [Web Studio](/studio/) or build the command-line toolchain from source ([Install OUMUA](#/getting-started/install)).

## Verify a download

```sh
shasum -a 256 <file>                          # macOS / Linux
Get-FileHash <file> -Algorithm SHA256         # Windows PowerShell
```

Compare the result with the checksum on the downloads page.

## For server operators

Publish release files with `node scripts/publish-release.mjs --version X.Y.Z --notes-file notes.md <files…>`. See the setup guide in the repository.

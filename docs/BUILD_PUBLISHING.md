# Build Publishing & Release Manifest Guide

Friday Builds is completely **engine-agnostic**. Whether you build in **Godot, Unity, Unreal, GameMaker, Love2D, PyGame, or HTML5**, any Windows game distributed as a `.zip` archive on GitHub Releases works out of the box when it includes a `friday-builds.manifest.json`.

## 1. Release Manifest (`friday-builds.manifest.json`)

Place `friday-builds.manifest.json` at the root of your Windows `.zip` archive (or inside a single top-level wrapper folder) and optionally upload a standalone copy as a GitHub Release asset for pre-download checksum verification.

```json
{
  "schemaVersion": 1,
  "gameId": "signal-drift",
  "name": "Signal Drift",
  "version": "1.0.0",
  "executable": "SignalDrift.exe",
  "args": [],
  "workingDir": ".",
  "engine": "Godot 4",
  "platform": "win32",
  "sha256": "optional-64-char-lowercase-hex-sha256-of-the-zip",
  "notes": "Initial jam release."
}
```

### Field Reference

| Field | Required | Description |
| :--- | :---: | :--- |
| `schemaVersion` | Yes | Must be `1`. |
| `gameId` | Yes | Matches the game's `id` in `friday-builds.json`. |
| `name` | Yes | Human-readable game title. |
| `version` | Yes | Semantic version string (e.g. `1.0.0`, `1.1.0-rc.1`). Used for update detection. |
| `executable` | Yes | Safe relative path inside the archive to the Windows `.exe`, `.cmd`, or `.bat` entrypoint (no `..`, drive letters, or leading slashes). |
| `args` | No | Optional array of CLI arguments passed on launch. |
| `workingDir` | No | Safe relative working directory inside the extracted folder (defaults to executable's directory). |
| `engine` | No | Engine/framework label displayed in the launcher. |
| `platform` | Yes | Must be `"win32"`. |
| `sha256` | No | Lowercase hex SHA-256 of the `.zip` archive. Verified before extraction when present in the standalone manifest asset. |
| `notes` | No | Short release summary. |

## 2. Archive Safety Rules

Every downloaded build passes through `SafeZipExtractor` before installation:

1. **No path traversal**: Entries containing `..`, leading `/` or `\`, Windows drive prefixes (`C:`), or null bytes are rejected.
2. **No symlinks**: POSIX symlink entries are rejected.
3. **No colliding filenames**: Case-insensitive colliding paths and Central Directory / Local Header mismatches are rejected.
4. **Zip bomb protection**: Enforces default limits of **2 GB** total uncompressed size and **10,000** files.
5. **Executable verification**: After extraction into an isolated staging directory, `friday-builds.manifest.json` is validated with Zod and `executable` must exist as a regular file inside the install folder before the build is atomically swapped into place.

## 3. GitHub Actions Workflows

Ready-to-use workflow templates live in [`docs/github-actions/`](github-actions/):

- **[`publish-windows-build.yml`](github-actions/publish-windows-build.yml)** — Reusable, engine-agnostic workflow that validates your build folder, generates `friday-builds.manifest.json`, zips the Windows build, computes the SHA-256 digest, and publishes both the `.zip` and standalone manifest to a GitHub Release on every `v*` tag.
- **[`godot-windows-release.yml`](github-actions/godot-windows-release.yml)** — Example Godot 4 Windows export job calling `publish-windows-build.yml`.
- **[`unity-windows-release.yml`](github-actions/unity-windows-release.yml)** — Example Unity Windows build job calling `publish-windows-build.yml`.

### Quick Publishing Checklist

1. Copy `docs/github-actions/publish-windows-build.yml` (and optionally your engine workflow) into `.github/workflows/` in your game repository.
2. Push a semantic version tag:
   ```powershell
   git tag v1.0.0
   git push origin v1.0.0
   ```
3. Wait for GitHub Actions to publish the release.
4. In Friday Builds, click **Sync now** (or **Refresh** inside the game's Workspace)—the launcher automatically detects the new build and displays **Install** or **Update to vX.Y.Z**.

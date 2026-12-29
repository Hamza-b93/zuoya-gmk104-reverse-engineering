# Flathub submission

Files prepared for the Flathub submission of **Keeb Control**
(`io.github.Hamza-b93.keeb_control`):

- `io.github.Hamza-b93.keeb_control.yml` — Flatpak manifest (Electron base app + offline npm sources).
- `io.github.Hamza-b93.keeb_control.metainfo.xml` — AppStream metadata.
- `io.github.Hamza-b93.keeb_control.desktop` — desktop entry.
- `io.github.Hamza-b93.keeb_control.png` — 512×512 app icon.
- `keeb-control.sh` — launcher wrapper (`zypak-wrapper`).

Local checks that pass:

```bash
desktop-file-validate packaging/flathub/io.github.Hamza-b93.keeb_control.desktop
appstreamcli validate packaging/flathub/io.github.Hamza-b93.keeb_control.metainfo.xml
```

`appstreamcli` reports one warning for the hyphen in the GitHub username
(`cid-rdns-contains-hyphen`); the app ID matches the existing release identity
(`appId` in `gui/package.json`), so keep it consistent unless Flathub asks to
rename the whole app.

## Remaining external steps

1. Generate the offline npm source list (Flathub cannot download at build time):
   ```bash
   pipx install flatpak-node-generator
   flatpak-node-generator npm gui/package-lock.json -o packaging/flathub/node-sources.json
   ```
   Electron and native module prebuilds (node-hid/sharp) also need to be mirrored
   into the generated cache; verify with `flatpak-builder --force-clean build-dir packaging/flathub/io.github.Hamza-b93.keeb_control.yml`
   (the `flatpak-builder` package and Flathub runtimes are additional host deps).
2. Fork `flathub/flathub`, add a new repo `io.github.Hamza-b93.keeb_control` with
   the files in this folder (plus `node-sources.json`), and open a pull request.
   The PR requires the Flathub/GitHub account of the app owner.

Note: the release workflow already builds a working `.flatpak` via
`electron-builder --linux flatpak`; the Flathub files here are for listing the
app in the Flathub store.

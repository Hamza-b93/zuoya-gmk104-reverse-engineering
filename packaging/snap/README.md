# Snap Store

The release workflow already builds the strict-confinement Snap
(`gui/dist/keeb-control_0.1.3_amd64.snap`) using the `build.snap` config in
`gui/package.json` (`raw-usb`, `hardware-observe` plugs).

## Publish (needs the owner's Snap Store account)

```bash
# One-time: register the snap name and log in
snapcraft register keeb-control
snapcraft login
snapcraft export-login --snaps keeb-control --acls package_access,package_push,package_update,package_release snap-login.txt

# Upload the CI-built snap (or build locally with `npm run dist:all`)
snapcraft upload --release=stable gui/dist/keeb-control_0.1.3_amd64.snap
```

## CI hook

Create a GitHub Actions secret `SNAPCRAFT_STORE_CREDENTIALS` from the exported
login file. Then the `snap-store` job in `.github/workflows/release.yml` (manual
`workflow_dispatch`) uploads the built snap to the `stable` channel. The job is a
no-op when the secret is not configured.

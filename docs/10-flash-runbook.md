# Flash Runbook — ZMK on the GMK104 (Track B)

Step-by-step operating procedure derived from [`05-zmk-porting-plan.md`](05-zmk-porting-plan.md)
and the upstream [`scholzri/rainy75-zmk`](https://github.com/scholzri/rainy75-zmk)
instructions (`INSTALL.md`, `docs/recovery.md`). **Nothing in this runbook has been run
against a GMK104 yet beyond the read-only OTA version probe.** Treat every write as
risky until the first diagnostic flash succeeds.

> **Trade-offs you accept before starting:** flashing ZMK loses the **2.4 GHz dongle**
> and the **color screen**; you get USB + BLE, per-key RGB, and ZMK Studio instead of
> VIA. Recovery from a bad flash needs a **Telink Burning EVK** (SWS/PA7) and opening
> the case. Do not start without one on hand.

---

## Pre-flight safety checklist

- [ ] Stock firmware image is present and verified:
      `extracted/zuoya-gmk104-stock-fw-V0111.bin` (140 244 bytes, SHA-256
      `5442850a423a44ad003b46a6fc7b13573fdebad2843daf9a92ae35817313bedf`, KNLT at `0x08`,
      declared length matches file size). Check with
      `cd gui && npm run ota-probe -- --info ../extracted/zuoya-gmk104-stock-fw-V0111.bin`.
- [ ] OTA interface answers the read-only version query on **this** unit:
      `cd gui && npm run ota-probe`. Expected: `05 01 08 ...` reply shape; a CRC field
      is returned (the version field reads `0x00000000` on V01.11).
- [ ] Read-only smoke probes pass: `cd gui && npm run handshake` and `npm run doctor`.
- [ ] A **Telink Burning EVK** (`TLSRGSOCBK56B`) + BDT Linux tool + EVK firmware v4.7+
      is available, and you have opened/tested the SWS/VCC/GND pads on the PCB (or
      accept the brick risk).
- [ ] Rainy75-zmk is forked and building: Zephyr SDK **0.17.0 exactly**, `west`,
      `hal_telink`, MCUboot pinned by the rainy75 manifest, `mcumgr` on `PATH`.
- [ ] `zmk-port/boards/zuoya_gmk104/` is copied into the fork and its `BOARD-README.md`
      status table has been read.
- [ ] You know the layout variant of the unit (ANSI vs ISO) and have the matching
      VIA JSON/keymap conversion.
- [ ] Wireless switch on the keyboard is **OFF** while doing hardware work (under the
      CapsLock keycap). Keep USB connected.
- [ ] Battery is charged / USB is reliable; do not unplug mid-flash.

---

## Step 1 — Verify the stock OTA path (read-only)

From the repo root:

```bash
cd gui
npm run ota-probe
```

This sends **only** the YKQ version query (`[0x05, 0x01, 0x00, 0x00]`, FF-padded) to the
`0xFFEF` interface and prints the reply. Success (`05 01 08` reply) confirms the USB
packetization matches the stock flasher the rainy75 tooling drives. It writes nothing.

Compare the reply and protocol constants against rainy75's `reverse/tools/ota_flasher.py`
before any write:

| Constant               | Value                                                                |
| ---------------------- | -------------------------------------------------------------------- |
| Usage page / report ID | `0xFFEF` / `0x05`                                                    |
| Version query          | `01 00 00` (data bytes), FF-padded to 63                             |
| CRC16                  | poly `0xA001`, init `0xFFFF` (`crc16Telink` in `gui/src/ota.js`)     |
| Segment                | `index(2 LE) + data(16) + crc16(2 LE)` = 20 bytes, 3 per HID report  |
| Start / end commands   | `02 02 00 01 FF` / `02 06 00 02 FF <lastIdx LE16> <~lastIdx+1 LE16>` |

Known deltas to verify before the first **write**:

- **Image header layout.** The GMK104 stock image starts with a little-endian length at
  `0x00` and the `KNLT` marker at `0x08`. Upstream `ota_flasher.py --info` looks for the
  marker at `0x20`; its file-safety check would reject our stock image until the fork's
  parser is adjusted. Confirm the bridge firmware produced by the fork has the layout
  the GMK104 bootloader expects.
- **Version field.** The GMK104 reports `0x00000000` in the version field while returning
  a non-zero CRC; do not treat a zero version as a failed probe — check the reply shape
  and CRC instead.

If the probe times out or returns an unexpected shape, **stop** — the no-case path is not
confirmed on this unit.

## Step 2 — Prepare the build workspace

```bash
# Example layout; follow rainy75's docs/zmk-firmware.md for exact toolchain steps.
git clone https://github.com/scholzri/rainy75-zmk.git ~/rainy75-zmk
cd ~/rainy75-zmk
git checkout -b zuoya-gmk104
cp -r "/home/helmaar/Documents/Web-Projects/Personal/ZUOYA GMK104/zmk-port/boards/zuoya_gmk104" \
      zmk/boards/
```

- Build inside the **Arch distrobox** documented by rainy75, with **Zephyr SDK 0.17.0**
  at `toolchain/zephyr-sdk-0.17.0`, a `.venv`, `west update`, then
  `pip install -r zephyr/scripts/requirements.txt && west zephyr-export`.
- Wire the `zuoya_gmk104` board into the build script / manifest the same way
  `rainy75` is wired (check `build.sh` board selection).
- Resolve the two remaining board unknowns before writing useful firmware:
  - Rows 6–7 GPIOs (likely `PE3` and `PD7` per `docs/07-firmware-gpio-re.md`; confirm).
  - RGB LED count and position→index map (full-size ≈ 104+ LEDs).
- Convert the VIA JSON keymap with rainy75's `via_dump_keymap.py` into
  `zuoya_gmk104.keymap`.

## Step 3 — Build the images

```bash
# From the rainy75-zmk fork, using the GMK104 board target.
./build.sh -a --ansi     # or --iso, depending on the unit
```

Expected outputs: `build/combined.bin` (MCUboot + ZMK app) and
`build-bridge/bridge_ota.bin` (the stock-OTA transition image).

Before flashing, keep a local copy of the stock image where `restore_stock.sh` can find
it and verify the hash matches the checklist above. If `restore_stock.sh` expects a
different container than the GMK104 `KNLT@0x08` image, prepare/convert it now, **before**
the first write.

## Step 4 — First diagnostic flash

```bash
# With the keyboard plugged in on stock firmware.
./install_zmk.sh
```

`install_zmk.sh` (interactive; read each prompt) does two stages over USB, no debugger:

1. OTA-flashes `bridge_ota.bin` through the stock YKQ protocol (runs from flash bank 1).
2. The bridge writes the full MCUboot + ZMK image to `0x0` via a RAM trampoline and
   resets into ZMK.

The keyboard should re-enumerate as a ZMK device (upstream rainy75 uses `1d50:615e`; the
GMK104 USB IDs come from the board port). Expect ~1–2 minutes. If it stalls mid-step,
the stages are idempotent — re-plug and re-run, but see the recovery section before
retrying repeatedly.

Then check:

- Basic typing works; confirm the matrix matches the expected 8×15 layout.
- Use the diagnostic build / `rainy75_rgb.py`-style probing to confirm rows 6–7 GPIOs,
  the ESC/tall-key cells (`RC(0,0)`/`RC(7,13)`), and RGB count/order.
- Iterate the board dts / RGB map, rebuild, and update with mcumgr DFU:

```bash
# About 12 s with the rainy75 DFU helper:
python3 reverse/tools/rainy75_dfu.py upload build/zephyr/zmk.signed.bin --test --reset

# Or with mcumgr (about 85 s over USB):
mcumgr --conntype serial --connstring "dev=/dev/ttyACM0,baud=115200" \
  image upload build/zephyr/zmk.signed.bin
mcumgr --conntype serial --connstring "dev=/dev/ttyACM0,baud=115200" image test <hash>
mcumgr --conntype serial --connstring "dev=/dev/ttyACM0,baud=115200" reset
```

## Step 5 — Restore stock firmware

```bash
./restore_stock.sh
# or: ./restore_stock.sh path/to/firmware
```

This writes the stock image back to `0x0` using ZMK's `flash_mgmt` mcumgr group and
resets. Calibration + Bluetooth MAC at `0xFE000` are left untouched by the restore
helper. After the reboot the keyboard should enumerate again as `320f:5055` on stock
V01.11; verify with `npm run ota-probe` and `npm run handshake` from `gui/`.

## Step 6 — If USB enumeration is gone (SWS recovery)

If a bad flash leaves the keyboard completely unresponsive, the only path back is the
**Telink Burning EVK** on the SWS pads. Full wiring/software notes are in rainy75's
`docs/recovery.md`; summary:

- Open the case; find the SWS/VCC/GND pads near the MCU (SWS = PA7; 3 wires).
- EVK wiring: `SWM → SWS`, `GND → GND`, `3.3 V → VCC`; set wireless switch OFF.
- Use BDT Linux v2.2.x with EVK firmware v4.7+, and rainy75's `reverse/tools/sws_flash.sh`
  (`setup`, `evk-version`, `dump`, `analyze`, `flash`, `restore`).
- Raw BDT equivalent: `sudo ./bdt B91 ac` (wake the chip first — deep sleep blocks SWS),
  `sudo ./bdt B91 rf 0 0x100000 -o dump.bin`, `sudo ./bdt B91 wf 0 -i firmware.bin`.
- **Dump first** (triple-read verified full 1 MB) so you capture per-device calibration +
  Bluetooth MAC at `0xFE000`. Never overwrite that region. Power-cycle after writing.

## Rollback / stop criteria

Abort and reassess if any of these happen:

- `npm run ota-probe` no longer returns the expected `05 01 08` reply shape.
- `install_zmk.sh` reports a firmware CRC rejection or the device stops acknowledging
  the bridge stage.
- The first ZMK build types the wrong keys or has dead rows/columns — fix the board
  map and re-flash via the stock OTA/bridge path (or DFU if ZMK already enumerates)
  rather than probing random GPIOs on hardware.
- The keyboard stops enumerating after a write — go straight to SWS recovery; do not
  keep writing.

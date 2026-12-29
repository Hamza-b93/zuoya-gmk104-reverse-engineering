// Read-only OTA preflight for the GMK104: confirm the stock YKQ/Telink flasher
// interface answers the firmware-version query without writing anything to flash.
// Also prints the header of a firmware .bin (--info) for comparison.
// Run: node ota-probe.js            # query the connected keyboard
//      node ota-probe.js --info <file.bin>
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { openInterface, USAGE, describe } from "./src/device.js";
import { OTA, parseOtaFirmware, probeVersion } from "./src/ota.js";

const infoIdx = process.argv.indexOf("--info");
if (infoIdx !== -1) {
  const file = process.argv[infoIdx + 1];
  if (!file) {
    console.error("Usage: node ota-probe.js --info <firmware.bin>");
    process.exit(2);
  }
  const info = parseOtaFirmware(readFileSync(file));
  console.log(`Firmware file: ${file}`);
  const buf = readFileSync(file);
  console.log(`  size        : ${info.totalSize} bytes`);
  console.log(
    `  KNLT marker : ${info.hasMagic ? `yes (offset 0x${info.magicOffset.toString(16)})` : "no"}`
  );
  if (info.declaredSize != null) {
    console.log(
      `  declared len: ${info.declaredSize} bytes (${info.sizeMatches ? "matches file size" : "does not match file size"})`
    );
  }
  console.log(`  sha256      : ${createHash("sha256").update(buf).digest("hex")}`);
  process.exit(0);
}

const ota = describe().find((d) => d.usagePage === `0x${USAGE.OTA.toString(16)}`);
if (!ota) {
  console.error("No OTA interface (usage page 0xffef) found — keyboard not connected?");
  process.exit(1);
}
console.log(`OTA interface: ${ota.path} (pid=${ota.productId})`);
let dev;
try {
  dev = openInterface(USAGE.OTA);
  const result = probeVersion(dev, { timeoutMs: 3000 });
  if (result.version != null) {
    console.log("✅ Stock YKQ/Telink OTA interface answered the version query.");
    console.log(`   firmware version: 0x${result.version.toString(16).padStart(8, "0")}`);
    console.log(`   firmware CRC    : 0x${result.crc.toString(16).padStart(8, "0")}`);
    console.log(`   raw reply       : ${result.raw.toString("hex")}`);
  } else if (result.timeout) {
    console.error(
      "❌ No reply to the version query (timeout). The OTA interface exists but is silent."
    );
    process.exitCode = 3;
  } else {
    console.error("❌ Unexpected reply shape:");
    console.error(`   raw: ${result.unexpected.toString("hex")}`);
    console.error(
      `   expected a ${OTA.VERSION_REPLY_LEN}+ byte report starting 05 01 08; ` +
        "the protocol may differ from the YKQ/rainy75 flasher."
    );
    process.exitCode = 4;
  }
} catch (e) {
  console.error(`❌ ${e.message}`);
  process.exitCode = 2;
} finally {
  dev?.close();
}

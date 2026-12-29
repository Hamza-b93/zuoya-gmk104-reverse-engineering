// Read-only Telink/YKQ USB-HID OTA helpers for the GMK104 (usage page 0xFFEF,
// report ID 5). The version query is the only command the preflight probe sends;
// flashing lives in the rainy75-zmk tooling, not here.
// Protocol reference: docs/03-firmware-and-flashing.md and
// scholzri/rainy75-zmk reverse/tools/ota_flasher.py.
export const OTA = {
  REPORT_ID: 0x05,
  REPORT_BYTES: 64,
  DATA_BYTES: 63,
  USAGE_PAGE: 0xffef,
  CMD_VERSION: 0x01,
  CMD_DATA: 0x02,
  VERSION_REPLY_LEN: 12,
  TLNK_OFFSET: 0x20,
  TLNK_MAGIC: Buffer.from([0x4b, 0x4e, 0x4c, 0x54]),
};

// CRC16 used by the Telink OTA segments: poly 0xA001 (reflected 0x8005),
// init 0xFFFF (same parameters as CRC-16/MODBUS, no final xor).
export function crc16Telink(data) {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return crc & 0xffff;
}

// Build the 64-byte version query report ([0x05, 0x01, 0x00, 0x00], FF padded).
export function buildVersionQuery() {
  const packet = Buffer.alloc(OTA.REPORT_BYTES, 0xff);
  packet[0] = OTA.REPORT_ID;
  packet[1] = OTA.CMD_VERSION;
  packet[2] = 0x00;
  packet[3] = 0x00;
  return packet;
}

// Parse the firmware-version reply:
// [0x05, 0x01, 0x08, ?, version LE32 at 4, crc LE32 at 8].
export function parseVersionReply(reply) {
  if (!reply || reply.length < OTA.VERSION_REPLY_LEN) return null;
  const buf = Buffer.from(reply);
  if (buf[0] !== OTA.REPORT_ID || buf[1] !== OTA.CMD_VERSION || buf[2] !== 0x08) return null;
  return {
    version: buf.readUInt32LE(4),
    crc: buf.readUInt32LE(8),
    raw: buf,
  };
}

// Send the read-only version query and wait for a reply. Returns the parsed
// reply, { unexpected: Buffer } for a reply that doesn't match the expected
// shape, or { timeout: true } when the device stays silent.
export function probeVersion(dev, { timeoutMs = 3000 } = {}) {
  dev.write(Array.from(buildVersionQuery()));
  const reply = dev.readTimeout(timeoutMs);
  if (!reply || reply.length === 0) return { timeout: true };
  const parsed = parseVersionReply(reply);
  return parsed ?? { unexpected: Buffer.from(reply) };
}

// Read the Telink image header fields without flashing. The GMK104 stock image
// (carved from the vendor updater) starts with a little-endian image length, a
// zero word, then the "KNLT" marker at offset 0x08.
export function parseOtaFirmware(data) {
  const buf = Buffer.from(data);
  const magicOffset = buf.subarray(0, Math.min(buf.length, 0x40)).indexOf(OTA.TLNK_MAGIC);
  const info = {
    totalSize: buf.length,
    hasMagic: magicOffset >= 0,
    magicOffset: magicOffset >= 0 ? magicOffset : null,
  };
  if (magicOffset >= 8) {
    info.declaredSize = buf.readUInt32LE(magicOffset - 8);
    info.sizeMatches = info.declaredSize === buf.length;
  }
  return info;
}

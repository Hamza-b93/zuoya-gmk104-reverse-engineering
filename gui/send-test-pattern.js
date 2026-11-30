// Sends a four-quadrant test pattern to the keyboard screen to check orientation.
// Top-left is white, top-right red, bottom-left green, bottom-right blue.
// If the panel shows them elsewhere, the image is flipped or rotated.
import { uploadImage } from "./src/screen-device.js";
import { SCREEN_WIDTH, SCREEN_HEIGHT } from "./src/screen.js";

const COLORS = {
  topLeft: [255, 255, 255],
  topRight: [255, 0, 0],
  bottomLeft: [0, 255, 0],
  bottomRight: [0, 0, 255],
};

const halfW = SCREEN_WIDTH / 2;
const halfH = SCREEN_HEIGHT / 2;
const rgb = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT * 3);
for (let y = 0; y < SCREEN_HEIGHT; y++) {
  for (let x = 0; x < SCREEN_WIDTH; x++) {
    const top = y < halfH;
    const left = x < halfW;
    const key = top ? (left ? "topLeft" : "topRight") : left ? "bottomLeft" : "bottomRight";
    rgb.set(COLORS[key], (y * SCREEN_WIDTH + x) * 3);
  }
}

const count = await uploadImage(rgb);
console.log(`Sent ${count} reports.`);

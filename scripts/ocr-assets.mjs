// Serve the generic OCR runtime locally. No images or player data are shipped.
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("public/ocr6", { recursive: true });
for (const [from, to] of [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "core.js"],
  [
    "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    "eng.traineddata.gz",
  ],
  ["tesseract.js/LICENSE.md", "LICENSE.txt"],
  ["tesseract.js-core/LICENSE", "core-LICENSE.txt"],
])
  copyFileSync("node_modules/" + from, "public/ocr6/" + to);

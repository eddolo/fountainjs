// PDF.js builds image annotation appearances in its worker using OffscreenCanvas.
let supported = false;
try {
  supported = Boolean(new OffscreenCanvas(1, 1).getContext('2d'));
} catch {
  // Some browsers provide canvas in the window only.
}
self.postMessage(supported);

// One H.264 stream keeps colour, coverage and sound on the same clock, even
// when a decoder skips frames. Only the transparent canvas is visible.
export function projectFilm(video, scene, recover) {
  const width = 392, height = 326;
  if (video.videoWidth !== width || video.videoHeight !== height * 2) return;

  const scan = document.createElement('canvas');
  scan.width = width;
  scan.height = height * 2;
  const source = scan.getContext('2d', { willReadFrequently: true });
  const canvas = document.createElement('canvas');
  canvas.className = 'encounter';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = width;
  canvas.height = height;
  const target = canvas.getContext('2d');
  if (!source || !target) return;

  const byFrame = typeof video.requestVideoFrameCallback === 'function';
  let handle, last = -1, closed = false;
  function schedule() {
    handle = byFrame ? video.requestVideoFrameCallback(paint) : requestAnimationFrame(paint);
  }
  function paint() {
    if (closed) return;
    try {
      if (video.readyState >= 2 && (byFrame || last !== video.currentTime)) {
        last = video.currentTime;
        source.drawImage(video, 0, 0);
        const frame = source.getImageData(0, 0, width, height * 2);
        const pixels = frame.data;
        // Top half is straight RGB, bottom half is a greyscale matte.
        // Discard compression noise at both ends of the alpha range.
        const offset = width * height * 4;
        for (let i = 0; i < offset; i += 4) {
          const a = pixels[i + offset + 1];
          pixels[i + 3] = a <= 8 ? 0 : a >= 247 ? 255 : a;
        }
        target.putImageData(frame, 0, 0, 0, 0, width, height);
      }
      schedule();
    } catch {
      recover();
    }
  }

  scene.append(canvas);
  schedule();
  return () => {
    closed = true;
    if (byFrame) video.cancelVideoFrameCallback(handle);
    else cancelAnimationFrame(handle);
    canvas.remove();
  };
}

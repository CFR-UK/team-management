/**
 * Consent-gated, still-image-only camera capture helper.
 * Enforces audio: false, captures exactly one still JPEG frame,
 * and stops every MediaStreamTrack immediately in finally{}.
 */
export async function captureSingleWebcamStillFrame(): Promise<string> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('camera_unavailable');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });

  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();

    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('canvas_context_unavailable');
    }
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    return dataUrl.replace(/^data:image\/jpeg;base64,/, '');
  } finally {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
}

export async function requestOsCameraPermissionPrompt(): Promise<
  'granted' | 'denied' | 'unavailable'
> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return 'unavailable';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    for (const track of stream.getTracks()) {
      track.stop();
    }
    return 'granted';
  } catch {
    return 'denied';
  }
}

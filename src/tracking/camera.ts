import { CAMERA } from '../config';

/** Opens the webcam. Throws an Error whose message can be shown to the user. */
export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot use a camera here. Open the app at http://localhost:5280 in Chrome or Edge.');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: CAMERA.width },
        height: { ideal: CAMERA.height },
        frameRate: { ideal: CAMERA.frameRate },
        facingMode: 'user',
      },
    });
  } catch (error) {
    throw new Error(explain(error));
  }
  video.srcObject = stream;
  await video.play();
  return stream;
}

export function closeCamera(video: HTMLVideoElement): void {
  if (video.srcObject instanceof MediaStream) for (const track of video.srcObject.getTracks()) track.stop();
  video.srcObject = null;
}

function explain(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') {
    return 'Camera access is blocked. Click the camera icon in the address bar, choose Allow, then press Start camera. The mouse still works.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found. You can use the mouse and keyboard.';
  if (name === 'NotReadableError') return 'Another program is using the camera. Close it (Zoom, Teams, Camera) and try again.';
  return `The camera could not start (${String(error)}). The mouse still works.`;
}

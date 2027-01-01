// Records the tab that the tester chooses in Chrome's own window. This runs in a hidden page of the
// extension, so that it goes on when the tab opens another page.
import { VIDEO, writeFile } from "./files.ts";
import { ASLEEP_MS, MAX_MS, type RecorderMessage } from "./state.ts";

// "avc3" can change its size, which happens when the window does.
const TYPES = ["video/mp4;codecs=avc3.42E01E", "video/webm;codecs=vp9", "video/webm"];

let recorder: MediaRecorder | undefined;

const tell = (message: RecorderMessage) => chrome.runtime.sendMessage(message);

// Every message of the extension gets here too. An error here would fail the ones for others.
chrome.runtime.onMessage.addListener((message: unknown) => {
  if (!isForUs(message)) return;
  if (message.type === "stop") recorder?.stop();
  else start().catch(() => tell({ type: "video-failed" }));
});

const isForUs = (message: unknown): message is RecorderMessage & { to: "recorder" } =>
  typeof message === "object" && message !== null && "to" in message;

async function start() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: false,
    // Enough to read text, and about 9 MB for each minute.
    video: {
      displaySurface: "browser",
      width: { max: 1600 },
      height: { max: 1600 },
      frameRate: { max: 15 },
    },
    // Only tabs are offered. Other windows can show things that have nothing to do with the test.
    monitorTypeSurfaces: "exclude",
    surfaceSwitching: "exclude",
  } as DisplayMediaStreamOptions);
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
  const parts: Blob[] = [];
  recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_200_000 });
  const { mimeType: mime } = recorder;
  recorder.ondataavailable = ({ data }) => parts.push(data);
  const startedAt = Date.now();
  let awakeAt = startedAt;
  // The clock goes on while the computer sleeps, and the video doesn't. So it ends there, because
  // otherwise its moments would be in the wrong place.
  const timer = setInterval(() => {
    const now = Date.now();
    if (now - awakeAt < ASLEEP_MS) awakeAt = now;
    if (now !== awakeAt || now - startedAt >= MAX_MS) recorder?.stop();
  }, 500);
  // Chrome's own "Stop sharing" ends the stream, and that stops the recorder too.
  recorder.onstop = async () => {
    clearInterval(timer);
    const now = Date.now();
    const ms = (now - awakeAt < ASLEEP_MS ? now : awakeAt) - startedAt;
    for (const track of stream.getTracks()) track.stop();
    try {
      const file = new Blob(parts, { type: mime });
      if (file.size === 0) throw new Error("Nothing was recorded");
      await writeFile(VIDEO, file);
      await tell({ type: "video-ready", startedAt, ms, bytes: file.size, mime });
    } catch {
      await tell({ type: "video-failed" });
    }
  };
  recorder.start(1000);
  await tell({ type: "video-started", startedAt });
}

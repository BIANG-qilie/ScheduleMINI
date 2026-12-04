import { DAY_MEMORY_PHOTO_MAX_BYTES } from "@/lib/day-memory-limits";

type FitRequest = {
  id: number;
  bytes: ArrayBuffer;
  mime: string;
};

type FitResponse =
  | { id: number; ok: true; mime: "image/jpeg"; bytes: ArrayBuffer }
  | { id: number; ok: false; error: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<FitRequest>) => void) | null;
  postMessage: (message: FitResponse, transfer?: Transferable[]) => void;
};

const MAX_EDGE = 1600;

scope.onmessage = (event) => {
  void fit(event.data);
};

async function fit(request: FitRequest) {
  try {
    const blob = new Blob([request.bytes], {
      type: request.mime || "application/octet-stream",
    });
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close?.();
      fail(request.id, "这张照片没法放入");
      return;
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    for (const quality of [0.72, 0.5, 0.35]) {
      const out = await canvas.convertToBlob({ type: "image/jpeg", quality });
      if (out && out.size > 0 && out.size <= DAY_MEMORY_PHOTO_MAX_BYTES) {
        const bytes = await out.arrayBuffer();
        scope.postMessage(
          { id: request.id, ok: true, mime: "image/jpeg", bytes },
          [bytes],
        );
        return;
      }
    }
    fail(request.id, "这张照片太大");
  } catch {
    fail(request.id, "这张照片没法放入");
  }
}

function fail(id: number, error: string) {
  scope.postMessage({ id, ok: false, error });
}

declare module "jpeg-js" {
  export function decode(
    buffer: Buffer,
    options?: { useTArray?: boolean; formatAsRGBA?: boolean; maxMemoryUsageInMB?: number },
  ): { data: Uint8Array; width: number; height: number };
  export function encode(
    image: { data: Uint8Array | Buffer; width: number; height: number },
    quality: number,
  ): { data: Uint8Array | Buffer };
}

declare module "pngjs" {
  export const PNG: {
    sync: {
      read: (buffer: Buffer) => { width: number; height: number; data: Buffer };
    };
  };
}

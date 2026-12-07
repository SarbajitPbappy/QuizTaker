/** Limits for handwritten-answer photos (the browser shrinks each photo to a ~300 KB JPEG first). */
export const IMG_MAX_BYTES = 900_000;
export const IMG_MIN_BYTES = 2_000;
export const IMG_PER_QUESTION = 6;
export const IMG_PER_ATTEMPT = 40;

export const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

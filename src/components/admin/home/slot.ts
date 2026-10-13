/** One file of a background or a category photo: what is there, upload progress, errors. */
export type SlotState = {
  url: string | null;
  /** Measured in the browser for a file uploaded now; the server checks it. */
  width: number | null;
  duration: number | null;
  /** "Checking the file" (null progress) or uploading (0–100). */
  busy: boolean;
  progress: number | null;
  error: string | null;
};

export const emptySlot = (url: string | null = null): SlotState => ({
  url,
  width: null,
  duration: null,
  busy: false,
  progress: null,
  error: null,
});

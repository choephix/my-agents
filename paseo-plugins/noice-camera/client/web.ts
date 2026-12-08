import type { PluginAttachmentItem } from "@getpaseo/plugin";
import type { PluginComposer } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { CHUNK_BYTES, UPLOAD_ID_LENGTH, uploads } from "../shared/camera";

// Web and desktop only: a file input is what lets a phone browser open its camera. The plugin
// typechecks without the DOM library, so this declares only what it uses.
interface PickedFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}
interface FileInput {
  type: string;
  accept: string;
  setAttribute(name: "capture", value: "environment"): void;
  hidden: boolean;
  readonly files: ArrayLike<PickedFile> | null;
  addEventListener(event: "change" | "cancel", listener: () => void, options: { once: true }): void;
  click(): void;
  remove(): void;
}
declare const document: {
  createElement(tag: "input"): FileInput;
  readonly body: { appendChild(node: FileInput): void };
};

export interface UploadRpcs {
  start(input: { name: string; mimeType: string; size: number }): Promise<{ uploadId: string }>;
  chunk(body: Uint8Array): Promise<{ received: number }>;
  finish(input: { uploadId: string }): Promise<PluginAttachmentItem>;
}

/**
 * Opens the phone's back camera (on a computer: a file dialog) for one photo or video,
 * uploads it to the host in chunks and attaches it to `composer`. Call it straight from a press so
 * the browser allows the picker. Resolves without attaching when the user cancels.
 */
export async function attachFromDevice(
  composer: PluginComposer,
  rpcs: UploadRpcs,
  onProgress: (percent: number) => void,
): Promise<void> {
  if (Platform.OS !== "web") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,video/*";
  // `"environment"`: a phone opens its back camera instead of the picker; computers ignore it.
  // The attribute, not the property: browsers without camera capture have no `capture` property.
  input.setAttribute("capture", "environment");
  input.hidden = true;
  document.body.appendChild(input);
  const file = await new Promise<PickedFile | undefined>((resolve) => {
    input.addEventListener("change", () => resolve(input.files?.[0]), { once: true });
    input.addEventListener("cancel", () => resolve(undefined), { once: true });
    input.click();
  });
  input.remove();
  if (!file) return;

  const { uploadId } = await rpcs.start({
    name: file.name,
    mimeType: file.type || "application/octet-stream",
    size: file.size,
  });
  for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
    const data = new Uint8Array(await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
    const body = new Uint8Array(UPLOAD_ID_LENGTH + data.byteLength);
    for (let i = 0; i < UPLOAD_ID_LENGTH; i++) body[i] = uploadId.charCodeAt(i);
    body.set(data, UPLOAD_ID_LENGTH);
    const { received } = await rpcs.chunk(body);
    onProgress(Math.floor((received / file.size) * 100));
  }
  composer.addAttachment({ sourceId: uploads.id, item: await rpcs.finish({ uploadId }) });
  // Closes the phone's controls sheet and puts the cursor in the prompt, ready for a message.
  await composer.focus();
}

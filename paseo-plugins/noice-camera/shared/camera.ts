import {
  defineAttachmentSource,
  defineRpc,
  PluginAttachmentItemSchema,
  PluginAttachmentSearchPayloadSchema,
} from "@getpaseo/plugin";
import { z } from "zod";

/** Every chunk starts with the upload id as this many ASCII bytes. */
export const UPLOAD_ID_LENGTH = 32;
/** Well under the relay's 32 MiB message limit. */
export const CHUNK_BYTES = 4 * 1024 * 1024;

export const startUpload = defineRpc({
  name: "camera.upload.start",
  input: z.object({ name: z.string(), mimeType: z.string(), size: z.number().int().nonnegative() }),
  output: z.object({ uploadId: z.string().length(UPLOAD_ID_LENGTH) }),
});

/** Body: the upload id (`UPLOAD_ID_LENGTH` ASCII bytes), then the next piece of the file. */
export const uploadChunk = defineRpc({
  name: "camera.upload.chunk",
  input: z.instanceof(Uint8Array),
  output: z.object({ received: z.number() }),
});

export const finishUpload = defineRpc({
  name: "camera.upload.finish",
  input: z.object({ uploadId: z.string() }),
  output: PluginAttachmentItemSchema,
});

export const searchUploads = defineRpc({
  name: "camera.search",
  input: z.object({ query: z.string() }),
  output: PluginAttachmentSearchPayloadSchema,
});

export const uploads = defineAttachmentSource({
  id: "uploads",
  title: "Camera upload",
  icon: "Camera",
  pickerTitle: "Attach a recent upload",
  searchPlaceholder: "Search by file name",
  search: searchUploads,
});

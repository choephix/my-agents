import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const modeSchema = z.enum(["fork", "full"]);
export const preferences = defineSettings({
  id: "context",
  scope: "host",
  version: 1,
  schema: z.object({ defaultMode: modeSchema.default("fork") }),
});

export const createSide = defineRpc({
  name: "create-side",
  input: z.object({ parentId: z.string().min(1), task: z.string().trim().default(""), mode: modeSchema.optional() }),
  output: z.object({ agentId: z.string(), mode: modeSchema }),
});

/** Raster types Paseo's daemon can resize and every provider reads. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const MAX_IMAGES = 10;
/** Per file. Paseo itself shrinks anything over 2000 px or 4.5 MiB before the provider sees it. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** All files together. Base64 adds a third; one RPC message must stay far below the relay's 32 MiB frame limit. */
export const MAX_TOTAL_IMAGE_BYTES = 12 * 1024 * 1024;
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;
export const imagesLabel = (count: number) => (count === 1 ? "1 image" : `${count} images`);

/** `images[].data` is plain base64, without a `data:` head, as Paseo's own composer sends it. */
export const createTangent = defineRpc({
  name: "create-tangent",
  input: z.object({
    parentId: z.string().min(1),
    task: z.string().trim().default(""),
    images: z.array(z.object({ data: z.string().min(1).max(base64Length(MAX_IMAGE_BYTES)), mimeType: z.enum(IMAGE_TYPES) })).max(MAX_IMAGES).default([]),
  })
    .refine(({ task, images }) => task !== "" || images.length > 0, "A tangent needs a task or an image.")
    // + 2 bytes per image: each one's base64 pads on its own.
    .refine(({ images }) => images.reduce((sum, image) => sum + image.data.length, 0) <= base64Length(MAX_TOTAL_IMAGE_BYTES + 2 * MAX_IMAGES), "The images are over 12 MB in total."),
  output: z.object({ agentId: z.string(), mode: modeSchema, title: z.string() }),
});

/** `folder` empty or the tab's own folder moves the agent itself; another folder continues it there. */
export const moveTab = defineRpc({
  name: "move-tab",
  input: z.object({ agentId: z.string().min(1), folder: z.string().trim().default(""), title: z.string().trim().default("") }),
  output: z.object({ agentId: z.string(), workspaceId: z.string(), how: z.enum(["moved", "fork", "full"]) }),
});

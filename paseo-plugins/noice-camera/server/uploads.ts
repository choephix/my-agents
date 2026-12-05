import type { PluginAttachmentItem, RpcInput } from "@getpaseo/plugin";
import { randomBytes } from "node:crypto";
import { mkdir, open, readdir, rename, rm, stat, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  UPLOAD_ID_LENGTH,
  type finishUpload,
  type searchUploads,
  type startUpload,
} from "../shared/camera";

const dir = join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "plugin-data", "noice-camera", "uploads");

interface Pending {
  path: string;
  handle: FileHandle;
  size: number;
  received: number;
  mimeType: string;
}

const pending = new Map<string, Pending>();

const MIME_BY_EXTENSION: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".3gp": "video/3gpp",
};

function stamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function toItem(path: string, name: string, mimeType: string, size: number): PluginAttachmentItem {
  const kind = mimeType.startsWith("image/") ? "photo" : mimeType.startsWith("video/") ? "video" : "file";
  const megabytes = (size / (1024 * 1024)).toFixed(1);
  return {
    id: path,
    identifier: name,
    title: `${kind[0].toUpperCase()}${kind.slice(1)}, ${megabytes} MB`,
    url: pathToFileURL(path).href,
    text: `The user attached a ${kind} (${mimeType}, ${megabytes} MB). It is saved at ${path}. Open that file to see it.`,
    resourceType: kind,
  };
}

export async function start({ name, mimeType, size }: RpcInput<typeof startUpload>) {
  await mkdir(dir, { recursive: true });
  const uploadId = randomBytes(UPLOAD_ID_LENGTH / 2).toString("hex");
  const safeName = name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "upload";
  const path = join(dir, `${stamp(new Date())}-${uploadId.slice(0, 4)}-${safeName}`);
  const handle = await open(`${path}.part`, "w");
  pending.set(uploadId, { path, handle, size, received: 0, mimeType });
  return { uploadId };
}

export async function chunk(body: Uint8Array) {
  const uploadId = Buffer.from(body.subarray(0, UPLOAD_ID_LENGTH)).toString("ascii");
  const upload = pending.get(uploadId);
  if (!upload) throw new Error("Unknown upload. Start it again.");
  const data = body.subarray(UPLOAD_ID_LENGTH);
  if (upload.received + data.byteLength > upload.size) {
    await abort(uploadId);
    throw new Error("The upload is larger than announced.");
  }
  await upload.handle.write(data);
  upload.received += data.byteLength;
  return { received: upload.received };
}

export async function finish({ uploadId }: RpcInput<typeof finishUpload>) {
  const upload = pending.get(uploadId);
  if (!upload) throw new Error("Unknown upload. Start it again.");
  if (upload.received !== upload.size) {
    await abort(uploadId);
    throw new Error(`Upload incomplete: ${upload.received} of ${upload.size} bytes arrived.`);
  }
  pending.delete(uploadId);
  await upload.handle.close();
  await rename(`${upload.path}.part`, upload.path);
  const name = upload.path.slice(dir.length + 1);
  return toItem(upload.path, name, upload.mimeType, upload.size);
}

/** The 30 newest uploads whose file name contains `query`. */
export async function search({ query }: RpcInput<typeof searchUploads>) {
  const needle = query.trim().toLowerCase();
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const matches = names
    .filter((name) => !name.endsWith(".part") && name.toLowerCase().includes(needle))
    .sort()
    .reverse()
    .slice(0, 30);
  const items = await Promise.all(
    matches.map(async (name) => {
      const path = join(dir, name);
      const mimeType = MIME_BY_EXTENSION[extname(name).toLowerCase()] ?? "application/octet-stream";
      return toItem(path, name, mimeType, (await stat(path)).size);
    }),
  );
  return { items };
}

async function abort(uploadId: string) {
  const upload = pending.get(uploadId);
  if (!upload) return;
  pending.delete(uploadId);
  await upload.handle.close();
  await rm(`${upload.path}.part`, { force: true });
}

/** Drops unfinished uploads when the plugin stops. */
export async function abortAll() {
  await Promise.all([...pending.keys()].map(abort));
}

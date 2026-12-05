import type { PluginServerContext } from "@getpaseo/plugin/server";
import { abortAll, chunk, finish, search, start } from "./server/uploads";
import { finishUpload, searchUploads, startUpload, uploadChunk } from "./shared/camera";

export default function contribute(server: PluginServerContext) {
  server.handle(startUpload, start);
  server.handle(uploadChunk, chunk);
  server.handle(finishUpload, finish);
  server.handle(searchUploads, search);
  return abortAll;
}

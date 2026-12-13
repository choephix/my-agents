import type { PluginServerContext } from "@getpaseo/plugin/server";
import { UsageService } from "./server/service";
import { snapshotRpc } from "./shared/model";
import { ringSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  const service = new UsageService(server.registerSettings(ringSettings));
  server.handle(snapshotRpc, ({ force }) => service.snapshot(force ?? false));
  return () => {};
}

import {
  type PluginClientContext,
  type PluginComposerItemProps,
  useComposer,
  useRpc,
} from "@getpaseo/plugin/client";
import { Action } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { attachFromDevice } from "./client/web";
import { finishUpload, startUpload, uploadChunk, uploads } from "./shared/camera";

function CameraAction({ layout }: PluginComposerItemProps) {
  const composer = useComposer();
  const start = useRpc(startUpload);
  const chunk = useRpc(uploadChunk);
  const finish = useRpc(finishUpload);
  const [percent, setPercent] = useState<number | null>(null);
  // A plugin can reach the camera only through a browser's file input; the phone apps have none.
  if (layout.platform !== "web") return null;
  return (
    <Action
      title={percent === null ? "Photo or video" : `Uploading ${percent}%`}
      icon="Camera"
      onPress={() =>
        attachFromDevice(composer, { start, chunk, finish }, setPercent).finally(() => setPercent(null))
      }
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addAttachmentSource(uploads);
  client.addComposerItem({ id: "camera", Component: CameraAction });
  return () => {};
}

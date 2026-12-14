import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, Text, View } from "react-native";
import { createTangent, IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGES, MAX_TOTAL_IMAGE_BYTES } from "../shared/preferences";
import { rpcErrorText } from "./move";

/*
 * A tangent with images: Paseo's composer refuses attachments on plugin slash commands, so
 * `/tangent --image` and the Command Center open this screen instead. Web and desktop only:
 * Paseo's native apps give plugins no image picker.
 */

/** `uri`: the file as a `data:` URL for the preview; its base64 part is what gets sent. */
type Picked = { key: number; uri: string; mimeType: (typeof IMAGE_TYPES)[number]; size: number };
const ACCEPTED: readonly string[] = IMAGE_TYPES;
const MB = 1024 * 1024;
const THUMB = 72;
const BUTTON = { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8 };

function readDataUrl(file: File): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(new Error(`Could not read ${file.name || "the image"}.`));
  reader.readAsDataURL(file);
  return promise;
}

/** The browser's file dialog; call it straight from a press so the browser allows it. */
function chooseFiles(onFiles: (files: File[]) => void): void {
  const input = Object.assign(document.createElement("input"), { type: "file", accept: IMAGE_TYPES.join(","), multiple: true, hidden: true });
  input.onchange = () => { onFiles([...(input.files ?? [])]); input.remove(); };
  input.oncancel = () => input.remove();
  document.body.appendChild(input);
  input.click();
}

/** Opened with the chat's agentId and title, and `task` to prefill. */
export function TangentScreen(props: PluginScreenProps) {
  const { params, theme, host, navigation } = props;
  const text = { color: theme.colors.foreground, fontSize: 14 };
  if (!params.agentId) return <Text style={{ ...text, padding: 24 }}>Open this from a chat: /tangent --image, or Command Center → Tangent with images.</Text>;
  if (Platform.OS === "web") return <Composer {...props} agentId={params.agentId} />;
  const agentId = params.agentId;
  return (
    <View style={{ gap: 16, padding: 24, maxWidth: 560 }}>
      <Text style={text}>Paseo's native apps don't give plugins an image picker yet. Send /tangent &lt;task&gt; from the chat, or open it in Paseo on the web or desktop to add images.</Text>
      {navigation ? (
        <Pressable accessibilityRole="button" onPress={() => navigation.openAgent({ agentId, serverId: host.id })} style={{ ...BUTTON, alignSelf: "flex-start", borderWidth: 1, borderColor: theme.colors.border }}>
          <Text style={text}>Back</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Composer({ params, theme, host, navigation, agentId }: PluginScreenProps & { agentId: string }) {
  const { colors } = theme;
  const launch = useRpc(createTangent);
  const [task, setTask] = useState(params.task ?? "");
  const [images, setImages] = useState<Picked[]>([]);
  const [problem, setProblem] = useState("");
  const [state, setState] = useState<"idle" | "starting" | "started">("idle");
  // Set from the first press until the answer, so a second press can't send twice.
  const pending = useRef(false);
  const nextKey = useRef(0);
  const root = useRef<View>(null);
  const text = { color: colors.foreground, fontSize: 14 };
  const hint = { color: colors.foregroundMuted, fontSize: 12 };
  const busy = state !== "idle";
  const ready = task.trim() !== "" || images.length > 0;

  const add = async (files: File[]) => {
    const problems: string[] = [];
    let count = images.length;
    let total = images.reduce((sum, image) => sum + image.size, 0);
    const accepted: File[] = [];
    for (const file of files) {
      const name = file.name || "Pasted image";
      if (!ACCEPTED.includes(file.type)) problems.push(`${name}: not PNG, JPEG, WebP or GIF.`);
      else if (file.size > MAX_IMAGE_BYTES) problems.push(`${name}: over ${MAX_IMAGE_BYTES / MB} MB.`);
      else if (count === MAX_IMAGES) { problems.push(`Up to ${MAX_IMAGES} images.`); break; }
      else if (total + file.size > MAX_TOTAL_IMAGE_BYTES) problems.push(`${name}: over ${MAX_TOTAL_IMAGE_BYTES / MB} MB in all.`);
      else { accepted.push(file); count++; total += file.size; }
    }
    setProblem(problems.join("\n"));
    try {
      const read = await Promise.all(accepted.map(async file => ({ key: nextKey.current++, uri: await readDataUrl(file), mimeType: file.type as Picked["mimeType"], size: file.size })));
      setImages(current => [...current, ...read]);
    } catch (error) { setProblem(rpcErrorText(error)); }
  };

  const submit = async () => {
    if (pending.current || !ready) return;
    pending.current = true;
    setState("starting");
    setProblem("");
    try {
      await launch({ parentId: agentId, task, images: images.map(({ uri, mimeType }) => ({ data: uri.slice(uri.indexOf(",") + 1), mimeType })) });
      setState("started");
      navigation?.openAgent({ agentId, serverId: host.id });
    } catch (error) {
      setProblem(rpcErrorText(error));
      setState("idle");
    } finally { pending.current = false; }
  };

  // The DOM listeners are attached once; they reach the current handlers through this.
  const latest = useRef({ add, submit });
  latest.current = { add, submit };
  useEffect(() => {
    // React Native Web refs are the DOM nodes themselves.
    const node = root.current as unknown;
    if (!(node instanceof HTMLElement)) return;
    // Paste inside this screen, or with nothing focused; other panes keep their own pastes.
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (!files.length || !(event.target === document.body || node.contains(event.target as Node))) return;
      event.preventDefault();
      void latest.current.add(files);
    };
    const onDragOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    const onDrop = (event: DragEvent) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.length) return;
      event.preventDefault();
      void latest.current.add(files);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      void latest.current.submit();
    };
    document.addEventListener("paste", onPaste);
    node.addEventListener("dragover", onDragOver);
    node.addEventListener("drop", onDrop);
    node.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("paste", onPaste);
      node.removeEventListener("dragover", onDragOver);
      node.removeEventListener("drop", onDrop);
      node.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <View ref={root} style={{ gap: 16, padding: 24, maxWidth: 640 }}>
      <View style={{ gap: 4 }}>
        <Text style={{ ...text, fontSize: 16, fontWeight: "600" }}>Tangent from “{params.title || "Untitled chat"}”</Text>
        <Text style={hint}>Runs in the background with this chat's memory; its answer comes back to the chat.</Text>
      </View>
      <TextInput value={task} onChangeText={setTask} autoFocus multiline editable={!busy}
        placeholder={images.length ? "Task (optional)" : "Task, or just images"} placeholderTextColor={colors.foregroundMuted}
        style={{ ...text, minHeight: 88, textAlignVertical: "top", backgroundColor: colors.surface1, borderColor: colors.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 }} />
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {images.map(image => (
            <View key={image.key}>
              <Image source={{ uri: image.uri }} resizeMode="cover" style={{ width: THUMB, height: THUMB, borderRadius: 8, backgroundColor: colors.surface1 }} />
              <Pressable accessibilityRole="button" accessibilityLabel="Remove image" disabled={busy} onPress={() => setImages(current => current.filter(other => other.key !== image.key))}
                style={{ position: "absolute", top: 4, right: 4, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.6)" }}>
                <Icon name="X" size={12} color="#ffffff" />
              </Pressable>
            </View>
          ))}
          {images.length < MAX_IMAGES ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Add images" disabled={busy} onPress={() => chooseFiles(files => void add(files))}
              style={{ width: THUMB, height: THUMB, borderRadius: 8, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
              <Icon name="ImagePlus" size={20} color={colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
        <Text style={hint}>Click +, paste or drop · PNG, JPEG, WebP, GIF · up to {MAX_IMAGES}, {MAX_TOTAL_IMAGE_BYTES / MB} MB in all · ⌘/Ctrl+Enter starts</Text>
      </View>
      {problem ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>{problem}</Text> : null}
      {state === "started" && !navigation ? <Text style={hint}>Started. It is in this chat's sub-agents strip.</Text> : null}
      <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
        {navigation ? (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => navigation.openAgent({ agentId, serverId: host.id })} style={{ ...BUTTON, borderWidth: 1, borderColor: colors.border }}>
            <Text style={text}>Cancel</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" disabled={busy || !ready} onPress={submit}
          style={{ ...BUTTON, flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: colors.accent, opacity: busy || !ready ? 0.5 : 1 }}>
          {state === "starting" ? <ActivityIndicator size="small" color={colors.accentForeground} /> : null}
          <Text style={{ color: colors.accentForeground, fontWeight: "600" }}>{state === "starting" ? "Starting…" : state === "started" ? "Started" : "Start tangent"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

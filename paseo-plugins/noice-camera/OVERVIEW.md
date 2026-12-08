Attaches a photo or video from your camera to the prompt, so you can show your agent what you
see. In a phone browser the button opens the phone's camera straight away (back camera, photo or
video); on a computer it opens a file dialog.

## Where it works

- Paseo in a browser (app.paseo.sh, also installed as a home-screen app) and the desktop app: a
  **Photo or video** button (camera icon) in the prompt bar. On a phone it sits in the Agent
  settings sheet, which opens from the model button under the prompt.
- The iOS and Android apps: no button. A plugin reaches the camera only through a browser's file
  input, and the phone apps give plugins no camera or file access. Paseo's own image button in
  those apps picks photos from the gallery. Uploads made elsewhere can still be attached there
  from the attachment menu (below).

## How it works

1. You shoot one photo or video. The button reads **Uploading N%** while it sends; when the file
   is attached, the sheet closes and the cursor is in the prompt, ready for a message.
2. The file goes to the host in 4 MB pieces (under the relay's 32 MB message limit, so long
   videos work through app.paseo.sh too) and is saved under
   `~/.paseo/plugin-data/noice-camera/uploads/`, named with the date, time and original file name.
3. A **Camera upload** pill appears on the prompt. When you send, the agent gets a text
   attachment with the file's type, size and full path, and opens the file itself. Agents that can
   read images (Claude, Codex, OMP) see the photo; for a video it depends on the agent's tools.

The attachment menu also lists **Camera upload**: it searches the 30 newest uploads by file name,
so any earlier upload can be attached again, from any client including the phone apps.

## Limits

- One file per press. On a phone the button never offers existing files: for a photo from the
  gallery, use Paseo's own Add image. The file is sent as is, no resizing or conversion (an
  iPhone HEIC photo stays HEIC).
- The agent receives a path, not an inline image, so the photo does not show as a thumbnail in the
  chat. Paseo gives plugins no way to add real image attachments.
- Uploads are never deleted automatically. Clear the folder above by hand when it grows.
- Unfinished uploads are deleted when the plugin stops; a cancelled picker uploads nothing.

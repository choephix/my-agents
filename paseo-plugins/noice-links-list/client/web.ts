import { Platform } from "react-native";

// Paseo's plugin types leave out the DOM library; declare only what this module uses.
/** Minimal shape of a DOM element, enough to hide it. */
interface DomNode {
  parentElement: DomNode | null;
  style: { display: string };
  closest(selector: string): DomNode | null;
}

/** Web only: hides the 16 px icon slot Paseo draws for every plugin pill: the pill button's child holding `node`, however deep Paseo nests the icon in it. */
export function hideParentSlot(node: unknown): void {
  if (Platform.OS !== "web" || !node) return;
  const pill = (node as DomNode).closest('button, [role="button"]');
  if (!pill) return;
  let slot = (node as DomNode).parentElement;
  while (slot && slot.parentElement !== pill) slot = slot.parentElement;
  if (slot) slot.style.display = "none";
}

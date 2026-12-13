import type { PluginClientContext, PluginPopoverProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { DetailsPopover, RingsFooterItem } from "./client/footer";
import { SettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const openSettings = () => client.openSettings("settings");
  const Popover = (props: PluginPopoverProps) => <DetailsPopover {...props} openSettings={openSettings} />;
  const FooterItem = (props: PluginSidebarItemProps) => <RingsFooterItem {...props} Popover={Popover} />;

  client.addSettingsScreen({ id: "settings", title: "Usage rings", icon: "Gauge", Component: SettingsScreen });
  client.addSidebarFooterItem({ id: "rings", title: "Usage rings", Component: FooterItem });
  client.addAction({
    id: "settings.open",
    title: "Usage rings settings",
    icon: "Gauge",
    context: "global",
    run: ({ openSettings: open }) => open("settings"),
  });
  client.addCommandCenterItem({ id: "settings", action: "settings.open", keywords: ["usage", "limits", "quota"] });
  return () => {};
}

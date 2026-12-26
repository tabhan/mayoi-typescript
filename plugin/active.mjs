// The setting "active" for a folder: "automatic", "on" or "off". text is the folder's own .mayoi/settings.json (""
// for none), read by the plugin itself (Mayoi takes no plugin setting from it); own is the person's setting.
export function chosen(text, own, name) {
  let value = own;
  try {
    const set = JSON.parse(text).plugins[name].active;
    if (set) value = set;
  } catch (e) { /* the folder chooses nothing */ }
  return value === "on" || value === "off" ? value : "automatic";
}

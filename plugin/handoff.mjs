// One key may be bound by several of these plugins, and Mayoi gives it to one of them whatever the folder. A command
// that is not for the open folder is handed to the plugin it is for, with HANDED as its argument: the one handed a
// command answers true when it took it and false when the folder is not its own, and never hands it on (no loop).
export const HANDED = "handoff";

// Runs the first installed command of another plugin, ids ending in one of ends, that takes the folder.
export async function handOff(commands, prefix, ends) {
  try {
    for (const { id } of await commands.list()) {
      if (id.startsWith(prefix + ".") || !id.startsWith("tabhan-") || !ends.some((e) => id.endsWith(e))) continue;
      if ((await commands.run(id, HANDED)) === true) return true;
    }
  } catch (e) {
    console.error(String(e)); // the other plugin failed: it said so, or its log does
  }
  return false;
}

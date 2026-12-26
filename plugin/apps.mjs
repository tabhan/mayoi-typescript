// The folders, relative to root ("" for root itself), that hold a file called name: a project may be in a
// subfolder. Folders of installed packages and build output are not looked into.
const SKIP = ["node_modules", "vendor", "var", "public"];
export async function appDirs(workspace, root, name) {
  try { if (await workspace.stat(root + "/" + name)) return [""]; } catch (e) { return []; }
  let files = [];
  try { files = await workspace.findFiles("{" + name + "}"); } catch (e) { return []; }
  return files.map((f) => f.split("/"))
    .filter((p) => p[p.length - 1] === name && p.length <= 3 && !p.some((s) => SKIP.includes(s) || s.startsWith(".")))
    .sort((a, b) => a.length - b.length || (a.join("/") < b.join("/") ? -1 : 1))
    .map((p) => p.slice(0, -1).join("/"));
}

# Finds node without relying on the editor's PATH (nvm, volta, fnm, asdf only
# set it in interactive shells), then runs the script given as $1 with the remaining arguments (for a
# language server: a short script that joins the resolver from them; see scripts/build.mjs).
# Embedded into plugin.json by scripts/build.mjs; no dollar-brace sequences.
n=$(command -v node 2>/dev/null)
d=$NVM_DIR
[ -n "$d" ] || d=$HOME/.nvm
if [ -z "$n" ] && [ -s "$d/nvm.sh" ] && command -v bash >/dev/null 2>&1; then
  # nvm.sh needs bash; it selects the default alias.
  n=$(NVM_DIR=$d bash -c '. "$NVM_DIR/nvm.sh" >/dev/null 2>&1; command -v node' 2>/dev/null)
fi
if [ -z "$n" ] && [ -s "$d/alias/default" ]; then
  v=$(cat "$d/alias/default")
  for c in "$d"/versions/node/v"$v"*/bin/node "$d"/versions/node/"$v"*/bin/node; do
    [ -x "$c" ] && n=$c
  done
fi
if [ -z "$n" ]; then
  for c in "$HOME/.volta/bin/node" "$HOME/.asdf/shims/node" "$HOME/.local/share/fnm/aliases/default/bin/node" \
    "$HOME/.fnm/aliases/default/bin/node" /usr/local/bin/node /opt/homebrew/bin/node "$d"/versions/node/*/bin/node; do
    [ -x "$c" ] && n=$c
  done
fi
if [ -z "$n" ]; then
  echo "$0: node not found. Install Node.js (for example with nvm) on this machine." >&2
  exit 127
fi
s=$1
shift
exec "$n" -e "$s" "$@"

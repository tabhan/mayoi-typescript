// Pure helpers for pick boxes over large lists (no Mayoi API here, so that node --test can
// load them).

// window.pick(items) for a large list whose items hold nothing but what a pick item has (label,
// description, detail, icon). Mayoi's window.pick copies every item twice in the plugin's
// interpreted JavaScript before it sends the list (items.map), which takes seconds for 100,000
// items and may get the plugin stopped. The items are in the shape to send already, so for the
// length of that call the list's map answers the list itself, and they are only serialised.
// Should a later Mayoi copy the items another way, this is a plain window.pick.
export function pickLarge(window, items, opts) {
  items.map = () => items; // an own property: JSON leaves it out of a list
  try {
    return window.pick(items, opts);
  } finally {
    delete items.map;
  }
}

// Runs fn over list in slices, letting the plugin's event loop turn between them, so that a long
// loop is not taken for one that never ends. Answers the results, in order.
export async function inSlices(list, fn, size = 5000) {
  const out = [];
  for (let i = 0; i < list.length; i += size) {
    const end = Math.min(i + size, list.length);
    for (let j = i; j < end; j++) out.push(fn(list[j], j));
    if (end < list.length) await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

// Times the steps of a command for the plugin log: const t = timer(); ...; t.lap("read"); ...;
// t.text() is "read 120 ms, parse 40 ms; 160 ms".
export function timer(now = Date.now) {
  const start = now();
  let last = start;
  const laps = [];
  return {
    lap(name) { const t = now(); laps.push(name + " " + (t - last) + " ms"); last = t; },
    text() { return laps.join(", ") + (laps.length ? "; " : "") + (now() - start) + " ms"; },
  };
}

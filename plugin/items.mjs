// Pure helpers of Go to Medusa Definition (no Mayoi API here, so that node --test can load them).

const TYPES = [
  ["workflow", "Workflows"], ["step", "Steps"], ["hook", "Workflow hooks"], ["event", "Events"], ["route", "API routes"],
  ["module", "Modules and container keys"], ["zone", "Admin widget zones"], ["subscriber", "Subscribers"], ["link", "Links"], ["job", "Scheduled jobs"],
  ["collection", "Payload collections"], ["global", "Payload globals"], ["block", "Puck blocks"], ["testStep", "Test steps"],
];

// The first box: "All types", then each type that has items, with its count. {label, description, kind}.
export function typeItems(list) {
  const counts = new Map();
  for (const it of Array.isArray(list) ? list : []) counts.set(it.kind, (counts.get(it.kind) || 0) + 1);
  const out = [{ label: "All types", description: String((Array.isArray(list) ? list : []).length), kind: "" }];
  for (const [kind, label] of TYPES) if (counts.get(kind)) out.push({ label, description: String(counts.get(kind)), kind });
  return out;
}

// The items of a type ("" for all), as the pick box takes them: the file and line stay on the item.
export function itemsOf(list, kind) {
  return (Array.isArray(list) ? list : []).filter((it) => !kind || it.kind === kind)
    .map((it) => ({ label: it.label, description: it.description, detail: it.detail, file: it.file, line: it.line }));
}

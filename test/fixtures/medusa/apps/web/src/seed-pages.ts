export const home = {
  root: { props: {} },
  content: [
    { type: "Hero", props: { id: "h1", heading: "Hi" } },
    { props: { id: "b1" }, type: "Banner" },
    { type: "Fancy", props: {} },
    { type: "text", label: "not a block" },
    { type: "Unknown", props: {} },
  ],
}

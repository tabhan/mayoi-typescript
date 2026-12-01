import type { GlobalConfig } from "payload"

export const Site: GlobalConfig = { slug: "site", fields: [{ name: "title", type: "text" }, { name: "tagline", type: "text" }] }

const make = ({ slug, fields }: { slug: string; fields: unknown[] }): GlobalConfig => {
  const g: GlobalConfig = { slug, fields } as never
  return g
}

export const footers = [make({ slug: "footer", fields: [{ name: "legal", type: "text" }] })]

// Not a global: a plain object with a slug.
export const page = { slug: "not-a-config", title: "x" }

import type { CollectionConfig } from "payload"
import { AUTHORS_SLUG } from "../slugs"
import { withHint } from "../hint"

export function createAuthors(): CollectionConfig {
  const authors: CollectionConfig = withHint({
    slug: AUTHORS_SLUG,
    fields: [{ name: "name", type: "text" }],
  })
  return authors
}

import { buildConfig } from "payload"
import { Posts } from "./collections/posts"
import { createAuthors } from "./collections/authors"
import { Site } from "./globals/site"

export default buildConfig({
  collections: [Posts, createAuthors(), { slug: "tags", fields: [] }],
  globals: [Site],
})

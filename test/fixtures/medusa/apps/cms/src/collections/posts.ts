import type { CollectionConfig } from "payload"
import { extraFields } from "../extra"

/** Posts: slug "comment-only" is not a collection. */
export const Posts: CollectionConfig = {
  slug: "posts",
  fields: [
    { name: "title", type: "text" },
    { name: "author", type: "relationship", relationTo: "authors" },
    { name: "related", type: "relationship", relationTo: ["posts", "tags"] },
    ...extraFields,
  ],
}

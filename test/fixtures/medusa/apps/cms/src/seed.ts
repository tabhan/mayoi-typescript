export async function seed(payload: any) {
  await payload.find({ collection: "posts", limit: 1 })
  await payload.create({ collection: "tags", data: {} })
  await payload.findGlobal({ slug: "site" })
  await payload.findByID({ collection: "authors", id: 1 })
  await payload.find({ collection: "nothing-here" })
  const res = await fetch(`${base}/api/posts?limit=1`)
  await fetch("/api/globals/site")
  await fetch("/api/not-a-collection")
}

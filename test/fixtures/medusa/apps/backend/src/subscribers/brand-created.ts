import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { BrandEvents } from "../lib/events"

export default async function brandCreatedHandler({ event, container }: SubscriberArgs<{ id: string }>) {
  const query = container.resolve("query")
  await query.graph({ entity: "brand", fields: ["id"] })
}

export const config: SubscriberConfig = {
  event: [BrandEvents.CREATED, "brand.audited"],
}

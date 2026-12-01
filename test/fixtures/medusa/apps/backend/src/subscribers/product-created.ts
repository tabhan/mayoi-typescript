import { ProductEvents } from "@medusajs/framework/utils"

export default async function productCreatedHandler() {}

export const config = {
  event: ProductEvents.PRODUCT_CREATED,
}

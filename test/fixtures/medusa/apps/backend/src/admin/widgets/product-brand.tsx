import { defineWidgetConfig } from "@medusajs/admin-sdk"

const ProductBrandWidget = () => <div>Brand</div>

export const config = defineWidgetConfig({
  zone: "product.details.after",
})

export default ProductBrandWidget

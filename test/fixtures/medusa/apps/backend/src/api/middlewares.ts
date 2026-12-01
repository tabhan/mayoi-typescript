import { defineMiddlewares } from "@medusajs/framework/http"

export default defineMiddlewares({
  routes: [
    { matcher: "/store/custom*", method: ["GET"], middlewares: [] },
    { matcher: "/admin/brands", method: ["POST"], middlewares: [] },
  ],
})

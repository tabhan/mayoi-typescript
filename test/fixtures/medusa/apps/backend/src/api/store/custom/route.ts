import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const productService = req.scope.resolve(Modules.PRODUCT)
  res.json({ ok: !!productService })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.json({})
}

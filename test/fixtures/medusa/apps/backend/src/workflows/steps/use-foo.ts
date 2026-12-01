import { createStep } from "@medusajs/framework/workflows-sdk"
import { FOO_MODULE } from "@fx/shared"
import * as keys from "@fx/shared"
import { BRAND_MODULE as BM } from "../../lib/events"

export const useFooStep = createStep("use-foo-step", async (name: string, { container }) => {
  const foo = container.resolve(FOO_MODULE)
  const again = container.resolve(keys.FOO_MODULE)
  const brand = container.resolve(BM)
  const variable = container.resolve(name)
  return [foo, again, brand, variable]
})

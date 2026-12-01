import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const createBrandStep = createStep(
  "create-brand-step",
  async (input: { name: string }, { container }) => {
    const brandModuleService = container.resolve("brand")
    const brand = await brandModuleService.createBrands(input)
    return new StepResponse(brand, brand.id)
  }
)

import { createBrandWorkflow } from "../create-brand"

createBrandWorkflow.hooks.brandCreated(async ({ brand }, { container }) => {
  const logger = container.resolve("logger")
  logger.info(brand.id)
})

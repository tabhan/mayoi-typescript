import { createWorkflow, createHook, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { createBrandStep } from "./steps/create-brand-step"
import { BrandEvents } from "../lib/events"

/**
 * Example in a comment: emitEventStep({ eventName: "comment.only" })
 */
export const createBrandWorkflow = createWorkflow(
  "create-brand",
  (input: { name: string }) => {
    const brand = createBrandStep(input)
    const brandCreated = createHook("brandCreated", { brand })
    emitEventStep({ eventName: BrandEvents.CREATED, data: { id: brand.id } })
    emitEventStep({ eventName: "brand.audited", data: {} })
    return new WorkflowResponse(brand, { hooks: [brandCreated] })
  }
)

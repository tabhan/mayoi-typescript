import { Modules } from "@medusajs/framework/utils"

export const POST = async (req, res) => {
  const engine = req.scope.resolve(Modules.WORKFLOW_ENGINE)
  await engine.run("create-brand", { input: req.body })
  res.json({})
}

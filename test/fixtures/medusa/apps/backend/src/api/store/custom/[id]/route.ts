export const GET = async (req, res) => {
  const eventBus = req.scope.resolve("event_bus")
  await eventBus.emit({ name: "brand.fetched", data: { id: req.params.id } })
  res.json({})
}

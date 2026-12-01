import { Module } from "@medusajs/framework/utils"
import BrandModuleService from "./service"
import { BRAND_MODULE } from "../../lib/events"

export default Module(BRAND_MODULE, {
  service: BrandModuleService,
})

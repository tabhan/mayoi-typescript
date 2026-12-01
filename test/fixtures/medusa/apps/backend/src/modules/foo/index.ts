import { Module } from "@medusajs/framework/utils"
import FooService from "./service"
import { FOO_MODULE } from "@fx/shared"

export default Module(FOO_MODULE, { service: FooService })

import { Module } from "@medusajs/framework/utils"
import { MercurModules } from "@fox-mall/types"

import MediaModuleService from "./service"

export default Module(MercurModules.MEDIA, {
  service: MediaModuleService,
})

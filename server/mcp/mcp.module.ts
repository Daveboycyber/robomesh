import { Module } from "@nestjs/common";
import { MeshModule } from "../mesh/mesh.module.js";
import { StoreModule } from "../store/store.module.js";
import { McpController } from "./mcp.controller.js";

@Module({ imports: [MeshModule, StoreModule], controllers: [McpController] })
export class McpModule {}

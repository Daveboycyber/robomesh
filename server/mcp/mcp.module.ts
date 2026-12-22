import { Module } from "@nestjs/common";
import { MeshModule } from "../mesh/mesh.module.js";
import { McpController } from "./mcp.controller.js";

@Module({ imports: [MeshModule], controllers: [McpController] })
export class McpModule {}

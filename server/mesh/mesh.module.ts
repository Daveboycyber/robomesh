import { Module } from "@nestjs/common";
import { StoreModule } from "../store/store.module.js";
import { MeshController } from "./mesh.controller.js";
import { MeshService } from "./mesh.service.js";

@Module({ imports: [StoreModule], controllers: [MeshController], providers: [MeshService], exports: [MeshService] })
export class MeshModule {}

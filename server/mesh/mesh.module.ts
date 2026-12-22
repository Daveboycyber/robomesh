import { Module } from "@nestjs/common";
import { PiModule } from "../pi/pi.module.js";
import { StoreModule } from "../store/store.module.js";
import { MeshController } from "./mesh.controller.js";
import { MeshService } from "./mesh.service.js";

@Module({ imports: [StoreModule, PiModule], controllers: [MeshController], providers: [MeshService], exports: [MeshService] })
export class MeshModule {}

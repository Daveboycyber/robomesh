import { Module } from "@nestjs/common";
import { McpModule } from "./mcp/mcp.module.js";
import { MeshModule } from "./mesh/mesh.module.js";
import { PaymentsModule } from "./payments/payments.module.js";
import { PayoutsModule } from "./payouts/payouts.module.js";
import { PiModule } from "./pi/pi.module.js";
import { ProtocolModule } from "./protocol/protocol.module.js";
import { ReadinessController } from "./readiness/readiness.controller.js";
import { RoomsModule } from "./rooms/rooms.module.js";
import { StoreModule } from "./store/store.module.js";

@Module({ imports: [PiModule, StoreModule, MeshModule, PaymentsModule, PayoutsModule, McpModule, RoomsModule, ProtocolModule], controllers: [ReadinessController] })
export class AppModule {}

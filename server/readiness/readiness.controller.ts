import { Controller, Get, Inject } from "@nestjs/common";
import { PiClient } from "../pi/pi.client.js";
import { Store } from "../store/store.js";

@Controller("readiness")
export class ReadinessController {
  constructor(@Inject(PiClient) private readonly pi: PiClient, @Inject(Store) private readonly store: Store) {}

  /** Says whether payments and the shared mesh are set up. Never returns the key itself. */
  @Get()
  readiness() {
    return { apiKeyConfigured: this.pi.key() !== null, sharedMesh: this.store.ready };
  }
}

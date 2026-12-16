import { Controller, Get, Inject } from "@nestjs/common";
import { PiClient } from "../pi/pi.client.js";

@Controller("readiness")
export class ReadinessController {
  constructor(@Inject(PiClient) private readonly pi: PiClient) {}

  /** Says whether payments are set up. Never returns the key itself. */
  @Get()
  readiness() {
    return { apiKeyConfigured: this.pi.key() !== null };
  }
}

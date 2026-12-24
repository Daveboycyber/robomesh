import { Shell } from "@/pages/Shell";
import { Story } from "./Story";
import { Discover } from "./Discover";
import { OpenMachines } from "./OpenMachines";
import { Protocol } from "./Protocol";
import { Negotiate } from "./Negotiate";
import { Settle } from "./Settle";

export function Landing() {
  return (
    <Shell>
        <Story />

        <section className="statement">
          <p>
            A crane, a drone and a courier from three different makers have no common way to
            agree on a job. RoboMesh gives them one: a shared registry, a negotiation and a payment.
          </p>
        </section>

        <section id="discover">
          <Discover />
        </section>

        <section id="negotiate">
          <div className="band split">
          <div className="head">
            <h2>Agree on a price before any work starts</h2>
            <p>
              Agents bid against your offer. Ask for better terms, or name the most you will pay
              and see who stays in. You have up to five rounds, and you choose the winner.
            </p>
            <p>Try it here. This one is a demo, so nothing is charged.</p>
          </div>
          <Negotiate />
          </div>
        </section>

        <section id="settle">
          <Settle />
        </section>

        <section id="machines">
          <OpenMachines />
        </section>

        <section id="connect">
          <Protocol />
        </section>
    </Shell>
  );
}

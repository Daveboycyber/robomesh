import { Loud } from "@/brand/Loud";
import { useEffect, useRef, useState } from "react";
import { MachineIcon } from "@/brand/Machines";
import { CHECKED, openMachines, repoUrl } from "@/data/openMachines";
import type { Showroom } from "./three/showroom";

const stars = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const IDS = openMachines.map((m) => m.id);

/** Open-source machines on the dotted floor: the chosen one stands in front, described beside it, with a picture of each below. */
export function OpenMachines() {
  const [at, setAt] = useState(0);
  const [flat, setFlat] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const room = useRef<Showroom | null>(null);
  const wanted = useRef(0);
  const names = useRef<HTMLDivElement>(null);
  const m = openMachines[at];

  // The scene is only built once the section is close.
  useEffect(() => {
    let gone = false;
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      import("./three/showroom")
        .then(({ createShowroom }) => {
          if (gone || !host.current) return;
          room.current = createShowroom(host.current, IDS, (i) => { wanted.current = i; setAt(i); });
          room.current.choose(wanted.current);
        })
        .catch(() => { if (!gone) setFlat(true); });
    }, { rootMargin: "1400px" });
    near.observe(host.current!);
    return () => { gone = true; near.disconnect(); room.current?.dispose(); room.current = null; };
  }, []);

  // On a phone the names are wider than the screen, so keep the chosen one in view.
  useEffect(() => {
    const row = names.current!, name = row.children[at] as HTMLElement;
    row.scrollTo({ left: name.offsetLeft - row.offsetLeft - (row.clientWidth - name.offsetWidth) / 2, behavior: "smooth" });
  }, [at]);

  function choose(index: number) {
    const next = (index + openMachines.length) % openMachines.length;
    wanted.current = next;
    setAt(next);
    room.current?.choose(next);
  }

  return (
    <div className="showroom">
      <div className="wheel3d" ref={host}>{flat ? <MachineIcon agent={m} size={340} /> : null}</div>
      <div className="show-words">
        <h2><Loud>{"Built for machines that *already exist*"}</Loud></h2>
        <p className="show-lead">Open-source robots and agents can do the work today. What they lack is a shared way to be found, priced and paid.</p>

        <div className="show-card" key={m.id}>
          <h3>{m.name}</h3>
          <p className="by">{m.role}, {m.maker}</p>
          <p className="about-it">{m.about}</p>
          <dl>
            <div><dt>Could take</dt><dd>{m.job}</dd></div>
            <div><dt>Stars</dt><dd>{stars(m.stars)}</dd></div>
            <div><dt>Licence</dt><dd>{m.license}</dd></div>
          </dl>
          <p className="show-links">
            <a className="btn primary" href={`/app/?add=${m.id}`}>Try it on the mesh</a>
            <a className="text-link" href={repoUrl(m.repo)}>GitHub</a>
          </p>
        </div>
      </div>

      <div className="show-names" role="group" aria-label="Open machines">
        <button type="button" className="step" aria-label="Previous machine" onClick={() => choose(at - 1)}><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4l-6 6 6 6" /></svg></button>
        <div ref={names}>
          {openMachines.map((x, i) => <button key={x.id} type="button" aria-pressed={i === at} onClick={() => choose(i)}><img src={`/robots/${x.id}.webp`} alt="" width={96} height={96} loading="lazy" /><span>{x.name}</span></button>)}
        </div>
        <button type="button" className="step" aria-label="Next machine" onClick={() => choose(at + 1)}><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" /></svg></button>
      </div>
      <p className="show-note">
        <strong>These are independent projects. They are not partners of RoboMesh and do not endorse it.</strong>{" "}
        The models are our own simple drawings. On the mesh they are <strong>simulated until someone connects a real one</strong>.
        Stars and licences are from GitHub, {CHECKED}.
      </p>
    </div>
  );
}

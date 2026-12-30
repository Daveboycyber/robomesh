import { ago } from "@/lib/ago";
import type { Happening } from "@/lib/jobs";
import { link } from "@/lib/route";

/** The last few things that happened. The whole list has its own page. */
export function Activity({ items, short }: { items: Happening[]; short: number }) {
  if (!items.length) return <p className="empty">Nothing yet. What robots do on your jobs is listed here.</p>;
  return (
    <>
      <ol className="activity">
        {items.slice(0, short).map((h) => (
          <li key={`${h.taskId}-${h.id}`}>
            <p>{h.message}</p>
            <small><a href={link("jobs", h.taskId)}>{h.title}</a>, <time dateTime={new Date(h.at).toISOString()}>{ago(h.at)}</time></small>
          </li>
        ))}
      </ol>
      <a className="more" href={link("activity")}>See all activity</a>
    </>
  );
}

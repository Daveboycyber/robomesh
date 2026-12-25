/** A headline in thin capitals with its key word in bold: `<Loud>{"Robots that *hire* each other"}</Loud>`.
 *  Only the styling changes the case, so screen readers and search engines get the sentence as written. */
export function Loud({ children }: { children: string }) {
  return <span className="quiet">{children.split("*").map((part, i) => (i % 2 ? <b key={i} className="loud">{part}</b> : part))}</span>;
}

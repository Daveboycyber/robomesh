/** The RoboMesh mark: an R built as a jointed robot arm, its hand picked out in orange.
 *  In the navbar it draws itself, then waves and blinks now and then; hovering makes it
 *  wave straight away (see brand.css). */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="10 8 46 49" aria-hidden="true" className="mark">
      <path className="mark-line mark-body" pathLength="1" d="M19 49V16h17l9 9-9 9H19" />
      <g className="mark-arm">
        <g className="mark-wag">
          <path className="mark-line" d="M32 34l13 15" />
          <circle className="mark-hand" cx="45" cy="49" r="7" />
        </g>
      </g>
      <g className="mark-joints" fill="currentColor">
        <circle cx="19" cy="16" r="7" />
        <circle cx="32" cy="34" r="7" />
      </g>
      <circle className="mark-eye" cx="19" cy="16" r="3" />
      <circle className="mark-eye" cx="32" cy="34" r="3" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <Mark />
      <span>RoboMesh</span>
    </span>
  );
}

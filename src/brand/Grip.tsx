/** RoboMesh's own sign for "a robot takes the job": a gripper, jointed like the arm in the logo, around a job. */
export const Grip = ({ size = 20 }: { size?: number }) => (
  <svg className="icon grip" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <path className="grip-left" d="M8.300 14.900L3.600 10.600l2-7.100" />
    <path className="grip-right" d="M11.700 14.900l4.700-4.300-2-7.100" />
    <circle cx="10" cy="16.200" r="2.100" />
    <circle className="grip-job" cx="10" cy="7.600" r="2.300" />
  </svg>
);

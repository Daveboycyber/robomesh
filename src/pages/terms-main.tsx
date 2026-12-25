// First, so that a page's own styles come after the shared ones.
import { mount } from "./mount";
import { Terms } from "./Terms";
import { Shell } from "./Shell";

mount(<Shell><Terms /></Shell>);

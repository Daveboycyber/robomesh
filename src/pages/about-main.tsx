// First, so that a page's own styles come after the shared ones.
import { mount } from "./mount";
import { About } from "./About";
import { Shell } from "./Shell";

mount(<Shell><About /></Shell>);

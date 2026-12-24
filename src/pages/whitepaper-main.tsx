// First, so that a page's own styles come after the shared ones.
import { mount } from "./mount";
import { Whitepaper } from "./Whitepaper";
import { Shell } from "./Shell";

mount(<Shell><Whitepaper /></Shell>);

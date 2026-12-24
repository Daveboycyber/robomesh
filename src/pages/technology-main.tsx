// First, so that a page's own styles come after the shared ones.
import { mount } from "./mount";
import { Technology } from "./Technology";
import { Shell } from "./Shell";

mount(<Shell><Technology /></Shell>);

import { greet } from './lib/greet';
import widget from "widget-kit";
import 'widget-kit/dist/extra';
export { default as Menu } from './lib/menu.js';

const lazy = () => import('./lib/menu');
const note = 'not a module';
const who = greet(note);

export default { lazy, who, widget };

import View from './lib/view';
import settings, { rate as r } from './lib/settings';

const v = new View();
const n = settings.getRate('x') + r;
const title = View.label(settings.missing);
export default { v, n, title };

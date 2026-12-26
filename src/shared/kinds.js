import { ICONS } from './icons.js';
/** Іконка обʼєкта: своя, інакше за видом, інакше будиночок */
export const kindIcon = k => k?.kind ? ICONS[k.icon] ? k.icon : kindIcon(k.kind) : ICONS[k] ? k : 'home';

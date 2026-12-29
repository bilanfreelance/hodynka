// Малюнки карти: пласкі, у двох-трьох тонах зеленого. Обʼєкти на карті малюнками не показуємо, лише іконка, назва й ціна (так просив заклад).
export const r1 = n => Math.round(n * 10) / 10;
/** Випадковість, однакова на всіх екранах: те саме місце, те саме дерево */
export const seeded = n => () => { n = (n * 16807 + 11) % 2147483647; return (n & 0xffff) / 0xffff; };
export const Tree = ({ x = 0, y = 0, s = 1, leafy, tone }) => <g transform={`translate(${r1(x)} ${r1(y)}) scale(${r1(s * 100) / 100})`}><rect x="-.45" y="2" width=".9" height="2.4" rx=".45" class="tr-trunk" />{leafy ? <circle cy="-.6" r="3.3" class={tone ? 'tr-leaf2' : 'tr-leaf'} /> : <path d="M0-4.2 2.8 2.2a.6.6 0 0 1-.5.8h-4.6a.6.6 0 0 1-.5-.8z" class={tone ? 'tr-leaf2' : 'tr-leaf'} />}</g>;
const Card = ({ children }) => <g transform="scale(.68)"><rect x="-4" y="-4" width="8" height="8" rx="4" class="tr-card" /><g transform="scale(.8)">{children}</g></g>, ink = d => () => <Card><path d={d} class="tr-ink" /></Card>;
export const DRAW = {
  lake: () => <path d="M-15-3C-14-11-4-12 3-11S16-6 15 2 6 11-3 10-16 5-15-3z" class="tr-water" />,
  trees: () => <><Tree x={-4.5} y={1} s={.9} tone /><Tree x={4.2} y={1.5} s={.8} tone /><Tree y={-1} s={1.15} /></>,
  bush: () => <><circle cx="-2" cy=".5" r="2.2" class="tr-leaf2" /><circle cx="1.8" cy=".7" r="2" class="tr-leaf2" /><circle cy="-.6" r="2.6" class="tr-leaf" /></>,
  flowers: () => <>{[[-2.8, .6, 1], [0, -1, 2], [2.7, .8, 3]].map(([x, y, n]) => <g key={n}><path d={`M${x} ${y}v2.6`} class="tr-stem" /><circle cx={x} cy={y} r="1.25" class={'tr-fl' + n} /><circle cx={x} cy={y} r=".45" class="tr-card" /></g>)}</>,
  rock: () => <><path d="M-4 2.2c-.6-2.4 1-4.7 3-4.7 1.6 0 2.2 1.1 3 2 1.7.2 2.8 1.3 2.5 2.7z" class="tr-rock" /><path d="M-1.6-.8c.5-.6 1.2-.8 1.8-.5" class="tr-rockl" /></>,
  parking: ink('M-1.3 2.3V-2.3H.5a1.5 1.5 0 0 1 0 3h-1.8'),
  bridge: () => <><rect x="-6" y="-2.6" width="12" height="5.2" rx="1" class="tr-wood" /><path d="M-4-2.6v5.2M-2-2.6v5.2M0-2.6v5.2M2-2.6v5.2M4-2.6v5.2" class="tr-plank" /></>,
  pier: () => <><rect x="-1.8" y="-6" width="3.6" height="12" rx=".8" class="tr-wood" /><path d="M-1.8-4h3.6M-1.8-2h3.6M-1.8 0h3.6M-1.8 2h3.6M-1.8 4h3.6" class="tr-plank" /></>,
  fire: () => <Card><path d="M0-2.6c.4 1.3 1.9 1.7 1.9 3.3A1.9 1.9 0 0 1-1.9.7c0-.8.5-1.2.8-1.7.3.5.6.6.8.6C-.7-1 -.3-1.9 0-2.6z" class="tr-fire" transform="translate(0 .6) scale(1.35)" /></Card>,
  gate: ink('M-2.2 2.6V-.2A2.2 2.2 0 0 1 2.2-.2v2.8zM.9 .5v.5'),
  lamp: () => <><circle cy="-.6" r="2.6" class="tr-glow" /><path d="M0 .4v3" class="tr-post" /><circle cy="-.6" r="1" class="tr-lamp" /></>,
  bench: ink('M-2.5-.2h5M-2.5 1.3h5M-2-1.7h4M-1.8 1.3v1.2M1.8 1.3v1.2'),
  reeds: () => <><path d="M-3.4 3.6C-3.6.6-3.2-1.6-2.4-3.6M-1 3.8C-1.2 0-1-2.8-.4-5M1.4 3.8C1.4.8 1.8-1.4 2.6-3.6M3.6 3.4C3.6 1.6 4-.2 4.8-1.6" class="tr-reed" /><path d="M-2.4-3.6l.5-1.6M-.4-5l.4-1.8M2.6-3.6l.6-1.6" class="tr-cane" /></>,
  boat: () => <><path d="M0-6C2.4-3.6 2.8-.6 2.4 4.4q-2.4 1-4.8 0C-2.8-.6-2.4-3.6 0-6z" class="tr-wood" /><path d="M-2.1-.8h4.2M-2.3 2h4.6" class="tr-plank" /></>,
  umbrella: () => <><circle r="3.6" class="tr-card" /><path d="M0 0V-3.6M0 0 3.1-1.8M0 0 3.1 1.8M0 0V3.6M0 0-3.1 1.8M0 0-3.1-1.8" class="tr-plank" /><circle r="3.6" class="tr-rim" /></>,
  fish: ink('M-2.7 0C-1.6-1.7.4-1.9 1.6 0L2.9-1.3v2.6L1.6 0C.4 1.9-1.6 1.7-2.700 0zM-1.4-.2h.01'),
  rods: ink('M-2.4 2.700 .4-2.700M-.6 2.700 2.200-2.700M-2.700 1.200h2.700M2.200-2.700C2.800-1.700 2.800-.7 2.700.6'),
  scales: ink('M0-2.800v1M-1.8-1.800h3.600v1.600h-3.600zM0-.2v1M0 .8A1 1 0 1 1-1 1.800'),
  play: ink('M-2.7 2.5-1.5-2.3h3L2.7 2.5M-.7-2.3v3.2M.7-2.3v3.2M-.9.9H.9'),
};
/** Половина ширини й висоти рухомого елемента: стільки місця йому дає живий шар */
export const SIZE = { trees: [8, 7], fire: [4, 4], bush: [5, 4], flowers: [5, 5] };

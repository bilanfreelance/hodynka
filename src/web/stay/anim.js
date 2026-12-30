// Додали житло: його фото перелітає з картки у «Ваш вибір». Рядка не видно на екрані (телефон): летить до суми внизу
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export function flyPhoto(id) {
  const from = document.querySelector(`.main article[data-look="${id}"] .su-p`), a = from?.getBoundingClientRect(); if (!a || calm()) return;
  const pic = from.cloneNode(true); Object.assign(pic.style, { position: 'fixed', left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px', margin: 0, zIndex: 60, pointerEvents: 'none', transformOrigin: '0 0' });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const row = document.querySelector(`[data-row="${id}"] .su-p`), r0 = row?.getBoundingClientRect(), seen = r0 && r0.top > 0 && r0.bottom < innerHeight - 90, b = seen ? r0 : document.querySelector('.bar .line')?.getBoundingClientRect(); if (!b || !pic.animate) return;
    document.body.append(pic); const k = seen ? r0.width / a.width : .3, x = b.left - a.left + (seen ? 0 : 24), y = b.top - a.top + (seen ? 0 : 12); if (seen) row.style.opacity = 0;
    pic.animate([{ transform: 'none' }, { transform: `translate(${x * .4}px,${y * .4 - 40}px) scale(${(1 + k) / 2 + .12})`, offset: .45 }, { transform: `translate(${x}px,${y}px) scale(${k})` }], { duration: 620, easing: 'cubic-bezier(.4,.1,.25,1)' }).onfinish = () => {
      pic.remove(); if (row) row.style.opacity = ''; (seen ? row.closest('[data-row]') : document.querySelector('.bar .line'))?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' }); };
    setTimeout(() => { pic.remove(); if (row) row.style.opacity = ''; }, 1000);
  }));
}

// «Почати спочатку» на кроках запису й оренди
import './reset.css'; import { useEffect, useState } from 'preact/hooks'; import { Btn, Icon } from '../shared/ui.jsx';

/** Скинути лише дати або почати все спочатку. Коли вже щось обрано, перепитуємо один раз; коли обрано лише дати, це одне й те саме, тож кнопка одна */
export function Reset({ dates, label = 'Скинути дати', chosen, clear, fresh }) {
  const [ask, set] = useState(false); useEffect(() => { if (!chosen) set(false); }, [chosen]);
  if (!dates && !chosen) return null;
  if (ask) return <div class="su-rs on" role="alertdialog" aria-label="Почати спочатку?"><span class="grow sm">Почати спочатку? Усе обране зникне.</span><Btn kind="sec" class="s" onClick={() => set(false)}>Ні</Btn><Btn class="dark s" onClick={fresh}>Так</Btn></div>;
  return <div class="su-rs">{dates && <button type="button" class="quiet" onClick={clear}><Icon n="x" s={16} />{label}</button>}{chosen && <button type="button" class="quiet" onClick={() => set(true)}><Icon n="undo" s={16} />Почати спочатку</button>}</div>;
}

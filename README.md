# Hodynka

Онлайн-запис для бізнесів послуг: застосунок для команди (Android і браузер), сторінка запису для клієнтів і кнопка для будь-якого сайту.

- `src/app`: застосунок бізнесу, `src/web`: запис для клієнтів і `widget.js`, `src/shared`: спільне
- `supabase/migrations`: база (PostgreSQL). Два записи на той самий час неможливі: це забороняє сама база
- `android`: оболонка застосунку
- `docs`: готова збірка для GitHub Pages (`npm run build && rm -rf docs && cp -r dist docs`)
- `dev`: локальний сервер і тести

`npm i`, `npm run build`, `npm run dev -- --seed`, `node dev/test.mjs`. Опис API: `API.md`.

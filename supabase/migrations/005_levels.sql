-- Рівні майстрів більше не створюються самі: новий власник бачив три ціни «за рівнем» і думав, що це три людини,
-- яких немає в команді. Тепер одна ціна на послугу; рівні додають, коли в команді справді різні ціни.
create or replace function internal.template(p_sphere text) returns jsonb language sql immutable as $$
  select case p_sphere
    when 'beauty' then '{"lv":[],"wk":["09:00","19:00","10:00","16:00",null,null],
      "sv":[["Манікюр з покриттям",90,[600]],["Манікюр з дизайном",120,[780]],["Педикюр",90,[700]],["Оформлення брів",60,[380]]]}'
    when 'medical' then '{"lv":[],"wk":["08:00","18:00","09:00","14:00",null,null],
      "sv":[["Первинна консультація",45,[800]],["Повторний прийом",30,[550]],["Огляд і план лікування",60,[900]],["Процедура",30,[450]]]}'
    when 'fitness' then '{"lv":[],"wk":["08:00","21:00","09:00","18:00","10:00","16:00"],
      "sv":[["Пробне тренування",60,[250]],["Персональне тренування",60,[550]],["Тренування для двох",60,[800]],["Розтяжка",45,[400]]]}'
    when 'education' then '{"lv":[],"wk":["09:00","20:00","10:00","16:00",null,null],
      "sv":[["Пробний урок",30,[200]],["Індивідуальний урок",60,[500]],["Урок для двох",60,[700]],["Підготовка до іспиту",90,[750]]]}'
    when 'auto' then '{"lv":[],"wk":["08:00","18:00","09:00","15:00",null,null],
      "sv":[["Діагностика авто",60,[500]],["Заміна оливи і фільтрів",60,[450]],["Шиномонтаж, 4 колеса",60,[800]],["Огляд ходової",45,[400]],["Заміна гальмівних колодок",90,[700]]]}'
    when 'repair' then '{"lv":[],"wk":["09:00","18:00","10:00","15:00",null,null],
      "sv":[["Діагностика",30,[200]],["Дрібний ремонт",60,[400]],["Складний ремонт",120,[900]],["Чищення і обслуговування",60,[500]]]}'
    when 'other' then '{"lv":[],"wk":["09:00","18:00","10:00","15:00",null,null],
      "sv":[["Консультація",30,[300]],["Послуга",60,[500]],["Розширена послуга",90,[700]]]}'
    when 'rooms' then '{"lv":[],"wk":["09:00","22:00","09:00","22:00","09:00","22:00"],"sv":[]}' end::jsonb
$$;

-- Хто працює сам і досі має рівні з шаблону: лишаємо ту ціну, яку клієнти вже бачать, і прибираємо рівні.
do $$
declare b uuid; me uuid;
begin
  for b, me in select x.id, (select r.level_id from public.resources r where r.business_id = x.id and r.kind = 'staff' and r.active limit 1)
      from public.businesses x
      where (select array_agg(l.name order by l.sort) from public.staff_levels l where l.business_id = x.id) in
          (array['Початківець', 'Майстер', 'Топ-майстер'], array['Лікар', 'Лікар першої категорії', 'Лікар вищої категорії'],
           array['Тренер', 'Старший тренер', 'Майстер-тренер'], array['Викладач', 'Досвідчений викладач', 'Експерт'])
        and (select count(*) from public.resources r where r.business_id = x.id and r.kind = 'staff') <= 1
        and not exists (select from public.staff_invites i where i.business_id = x.id and i.level_id is not null)
        and not exists (select from public.service_levels sl where sl.business_id = x.id and sl.duration_min is not null)
  loop
    update public.services s set price = sl.price from public.service_levels sl
      where s.business_id = b and sl.service_id = s.id and sl.level_id = me and sl.price is not null;
    delete from public.service_levels where business_id = b;
    update public.resources set level_id = null where business_id = b;
    delete from public.staff_levels where business_id = b;
  end loop;
end $$;

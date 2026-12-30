-- Жива карта: новий вигляд, берег, породи лісу, басейн, бруківка, гори, рівні прямокутники (q)
select internal.patch('internal.territory(uuid, jsonb)', $p$'r-evening', 'r-mist')$p$, $p$'r-evening', 'r-mist', 'live')$p$);
select internal.patch('internal.territory(uuid, jsonb)', $p$'{on,photo,items,live,osm,name,more,style}'$p$, $p$'{on,photo,items,live,osm,name,more,style,season,hour}'$p$);
select internal.patch('internal.territory(uuid, jsonb)', $p$then t ->> 'style' end);$p$, $p$then t ->> 'style' end)
|| jsonb_strip_nulls(jsonb_build_object('season', case when t ->> 'season' in ('summer', 'autumn', 'bare', 'thin', 'winter') then t ->> 'season' end, 'hour', case when t ->> 'hour' in ('day', 'night') then t ->> 'hour' end));$p$);
select internal.patch('internal.territory_items(jsonb)', $p$k in ('wood', 'water', 'sand', 'hill')$p$, $p$k in ('wood', 'water', 'sand', 'hill', 'pine', 'leaf', 'basin', 'yard', 'mount')$p$);
select internal.patch('internal.territory_items(jsonb)', $p$k in ('river', 'path', 'road')$p$, $p$k in ('river', 'path', 'road', 'beach', 'reed', 'stones', 'lamps')$p$);
select internal.patch('internal.territory_items(jsonb)', $p$k not in ('lake', $p$, $p$k not in ('peak', 'pool', 'round', 'tree', 'fir', 'lake', $p$);
select internal.patch('internal.territory_items(jsonb)', $p$'{k,pts}'$p$, $p$'{k,pts,q}'$p$);
select internal.patch('internal.territory_items(jsonb)', $p$jsonb_build_object('k', k, 'pts', pts); continue;$p$, $p$(jsonb_build_object('k', k, 'pts', pts) || case when ar and e -> 'q' = 'true' then '{"q": true}'::jsonb else '{}'::jsonb end); continue;$p$);

-- Jalankan sekali di Supabase SQL Editor.
create or replace function public.admin_usage_summary(days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d integer := greatest(1, least(coalesce(days, 30), 365)); since timestamptz := now() - make_interval(days => d);
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'total',  (select count(*) from public.usage_stats where created_at >= since),
    'avg_ms', (select round(avg(inference_ms)) from public.usage_stats where created_at >= since),
    'per_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'count', c, 'non_amd', non_amd, 'early_amd', early_amd, 'int_late_amd', int_late_amd) order by day)
      from (select (created_at at time zone 'Asia/Jakarta')::date as day, count(*) as c,
               count(*) filter (where predicted_class = 'non_amd') as non_amd,
               count(*) filter (where predicted_class = 'early_amd') as early_amd,
               count(*) filter (where predicted_class = 'int_late_amd') as int_late_amd
            from public.usage_stats where created_at >= since group by 1) x), '[]'::jsonb),
    'per_model', coalesce((select jsonb_agg(jsonb_build_object('model', model, 'count', c, 'avg_ms', a) order by c desc)
      from (select model, count(*) as c, round(avg(inference_ms)) as a
            from public.usage_stats where created_at >= since group by model) x), '[]'::jsonb),
    'per_class', coalesce((select jsonb_agg(jsonb_build_object('class', predicted_class, 'count', c) order by c desc)
      from (select predicted_class, count(*) as c
            from public.usage_stats where created_at >= since group by predicted_class) x), '[]'::jsonb)
  );
end;
$$;

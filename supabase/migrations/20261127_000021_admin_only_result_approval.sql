-- Biztonsági javítás: az eredmény jóváhagyása és visszavonása csak adminnak.
--
-- Az approve_match_result és a reset_match_submission eddig az anon
-- szerepnek is futtatható volt (security definer), vagyis a weboldal
-- nyilvános kulcsával bárki jóváhagyhatott tetszőleges eredményt, vagy
-- törölhetett egy már jóváhagyottat. Mostantól csak bejelentkezett admin
-- hívhatja őket; a weboldal ehhez az admin tokenjét küldi.
--
-- FONTOS SORREND: előbb az új weboldal-kód kerüljön ki (az küldi az admin
-- tokent), csak utána fusson ez a migráció, különben az élő oldalon az admin
-- átmenetileg nem tud eredményt jóváhagyni.
--
-- Az eredménybeküldés (submit_match_result, submit_custom_match_result)
-- továbbra is mindenkinek nyitott, az csak jóváhagyásra váró állapotot hoz létre.
--
-- A migráció többször is lefuttatható.

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('approve_match_result', 'reset_match_submission')
  loop
    execute format('revoke execute on function %s from public, anon', f.signature);
    execute format('grant execute on function %s to authenticated', f.signature);
  end loop;
end;
$$;

-- Ellenőrzés (mindkét sorban false kell legyen):
-- select p.oid::regprocedure, has_function_privilege('anon', p.oid, 'execute')
-- from pg_proc p join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public' and p.proname in ('approve_match_result', 'reset_match_submission');

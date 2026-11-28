-- Atualização 13: avisos (sininho).
-- Pode ser rodado mais de uma vez sem estragar nada.
-- 1) A pendência passa a guardar quem abriu e quando (o comentário já guardava).
-- 2) Cada pessoa guarda a data em que viu os avisos pela última vez, para valer no celular e no computador.

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'an_pendencias' and column_name = 'created_at') then
    alter table an_pendencias add column author text not null default '';
    alter table an_pendencias add column created_at timestamptz not null default now();
    -- o acerto abaixo não é uma alteração de ninguém: fica fora do histórico
    alter table an_pendencias disable trigger user;
    -- as que já existiam não viram aviso...
    update an_pendencias set created_at = '2026-11-01';
    -- ...menos as que o histórico sabe quem abriu e quando
    update an_pendencias p set created_at = l.at, author = upper(left(l.who, 1)) || substr(l.who, 2)
      from an_log l where l.tbl = 'pendencias' and l.op = 'I' and l.row_id = p.id and l.who <> 'sistema';
    alter table an_pendencias enable trigger user;
  end if;
end $$;

create table if not exists an_seen (
  user_id uuid primary key default auth.uid(),
  at timestamptz not null default now()
);
alter table an_seen enable row level security;
revoke all on an_seen from anon;
grant select, insert, update on an_seen to authenticated;
drop policy if exists "so a dona" on an_seen;
create policy "so a dona" on an_seen for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

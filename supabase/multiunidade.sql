-- ChromeAgenda multiunidade (22/12/2026)
begin;

create table if not exists public.unidades (
  id uuid primary key default gen_random_uuid(),
  sigla text not null unique,
  nome text not null,
  cnpj text, endereco text, telefone text, email text, observacoes text,
  ativa boolean not null default true,
  config jsonb not null default '{"bloqueio_horas":24}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.perfis add column if not exists admin_geral boolean not null default false;

create table if not exists public.perfil_unidades (
  id uuid primary key default gen_random_uuid(),
  perfil_id uuid not null references public.perfis(id) on delete cascade,
  unidade_id uuid not null references public.unidades(id) on delete cascade,
  cargo text not null default 'professor' check (cargo in ('professor','coordenador','orientador','admin_unidade')),
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado','bloqueado')),
  aprovado_por uuid, aprovado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (perfil_id, unidade_id)
);
create table if not exists public.convites_unidade (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  unidade_id uuid not null references public.unidades(id) on delete cascade,
  cargo text not null default 'professor' check (cargo in ('professor','coordenador','orientador','admin_unidade')),
  usado_em timestamptz,
  created_at timestamptz not null default now(),
  unique (email, unidade_id)
);

insert into public.unidades (sigla,nome) values
 ('EAA','Escola Adventista do Alvorada'),
 ('CACLI','Colégio Adventista do Campo Limpo')
on conflict (sigla) do update set nome=excluded.nome;

-- unidade_id nas tabelas da unidade
alter table public.turmas add column if not exists unidade_id uuid references public.unidades(id);
alter table public.horarios_aula add column if not exists unidade_id uuid references public.unidades(id);
alter table public.agendamentos add column if not exists unidade_id uuid references public.unidades(id);
alter table public.eventos_especiais add column if not exists unidade_id uuid references public.unidades(id);
alter table public.tentativas_agendamento add column if not exists unidade_id uuid references public.unidades(id);
update public.turmas set unidade_id=(select id from public.unidades where sigla='EAA') where unidade_id is null;
update public.horarios_aula set unidade_id=(select id from public.unidades where sigla='EAA') where unidade_id is null;
update public.agendamentos set unidade_id=(select id from public.unidades where sigla='EAA') where unidade_id is null;
update public.eventos_especiais set unidade_id=(select id from public.unidades where sigla='EAA') where unidade_id is null;

alter table public.turmas drop constraint if exists turmas_nome_turno_key;
alter table public.horarios_aula drop constraint if exists horarios_aula_unique;
drop index if exists public.ux_turmas_nome;
create unique index if not exists turmas_unidade_nome_turno on public.turmas(unidade_id,nome,turno);
create unique index if not exists horarios_unidade_unique on public.horarios_aula(unidade_id,segmento,turno,dia_semana,rotulo);
-- CACLI nasce com cópia de turmas e horários do EAA (estrutura editável pelo admin dela)
insert into public.turmas (nome,segmento,turno,unidade_id)
select t.nome,t.segmento,t.turno,u.id from public.turmas t, public.unidades u
where u.sigla='CACLI' and t.unidade_id=(select id from public.unidades where sigla='EAA')
and not exists (select 1 from public.turmas x where x.unidade_id=u.id);
insert into public.horarios_aula (segmento,rotulo,hora_inicio,hora_fim,ordem,turno,dia_semana,unidade_id)
select h.segmento,h.rotulo,h.hora_inicio,h.hora_fim,h.ordem,h.turno,h.dia_semana,u.id from public.horarios_aula h, public.unidades u
where u.sigla='CACLI' and h.unidade_id=(select id from public.unidades where sigla='EAA')
and not exists (select 1 from public.horarios_aula x where x.unidade_id=u.id);

-- Mario admin geral; Filipe admin EAA; demais atuais aprovados no EAA
update public.perfis set admin_geral=true where email='mariano.mariodealmeida@gmail.com';
insert into public.perfil_unidades (perfil_id,unidade_id,cargo,status,aprovado_em)
select p.id,u.id,
 case when p.email='filipe.sa@educadv.com.br' then 'admin_unidade' else 'professor' end,
 'aprovado',now()
from public.perfis p, public.unidades u
where u.sigla='EAA' and p.email <> 'mariano.mariodealmeida@gmail.com'
on conflict (perfil_id,unidade_id) do update set cargo=excluded.cargo,status='aprovado';

-- Davi: convite pronto, vira admin do CACLI ao se cadastrar com esse e-mail
insert into public.convites_unidade (email,unidade_id,cargo)
select 'davi.rduarte@adventistas.org',id,'admin_unidade' from public.unidades where sigla='CACLI'
on conflict (email,unidade_id) do update set cargo='admin_unidade',usado_em=null;

-- Funções de permissão
create or replace function public.is_admin_geral() returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.perfis where id=auth.uid() and admin_geral=true) $$;
create or replace function public.tem_vinculo(p_unidade uuid) returns boolean language sql stable security definer set search_path=public as $$
 select public.is_admin_geral() or exists(select 1 from public.perfil_unidades where perfil_id=auth.uid() and unidade_id=p_unidade and status='aprovado') $$;
create or replace function public.is_admin_unidade(p_unidade uuid) returns boolean language sql stable security definer set search_path=public as $$
 select public.is_admin_geral() or exists(select 1 from public.perfil_unidades where perfil_id=auth.uid() and unidade_id=p_unidade and status='aprovado' and cargo='admin_unidade') $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$
 select public.is_admin_geral() or exists(select 1 from public.perfil_unidades where perfil_id=auth.uid() and status='aprovado' and cargo='admin_unidade') $$;
create or replace function public.is_aprovado() returns boolean language sql stable security definer set search_path=public as $$
 select public.is_admin_geral() or exists(select 1 from public.perfil_unidades where perfil_id=auth.uid() and status='aprovado') $$;

-- Novo usuário: perfil + vínculos pedidos (metadata unidades=[siglas]) + convites por e-mail
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
declare v_sigla text; v_unidade uuid; v_conv record;
begin
  insert into public.perfis (id,nome,email,cargo,aprovado)
  values (new.id, coalesce(new.raw_user_meta_data->>'nome',split_part(new.email,'@',1)), new.email,'professor',false)
  on conflict (id) do nothing;
  if jsonb_typeof(new.raw_user_meta_data->'unidades')='array' then
    for v_sigla in select jsonb_array_elements_text(new.raw_user_meta_data->'unidades') loop
      select id into v_unidade from public.unidades where sigla=upper(v_sigla) and ativa;
      if v_unidade is not null then
        insert into public.perfil_unidades(perfil_id,unidade_id,cargo,status)
        values(new.id,v_unidade,'professor','pendente') on conflict do nothing;
      end if;
    end loop;
  end if;
  for v_conv in select * from public.convites_unidade where lower(email)=lower(new.email) and usado_em is null loop
    insert into public.perfil_unidades(perfil_id,unidade_id,cargo,status,aprovado_em)
    values(new.id,v_conv.unidade_id,v_conv.cargo,'aprovado',now())
    on conflict (perfil_id,unidade_id) do update set cargo=excluded.cargo,status='aprovado',aprovado_em=now();
    update public.convites_unidade set usado_em=now() where id=v_conv.id;
  end loop;
  return new;
end $$;

-- Proteção de vínculos
create or replace function public.protege_vinculo() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or public.is_admin_geral() then
    -- segue para regra de unidade única abaixo
  elsif tg_op='INSERT' then
    if new.perfil_id <> auth.uid() or new.cargo <> 'professor' or new.status <> 'pendente' then
      raise exception 'Solicitação de vínculo inválida.' using errcode='42501';
    end if;
  elsif tg_op='UPDATE' then
    if not public.is_admin_unidade(old.unidade_id) then
      raise exception 'Apenas o admin da unidade pode alterar vínculos dela.' using errcode='42501';
    end if;
    if new.cargo='admin_unidade' and old.cargo <> 'admin_unidade' then
      raise exception 'Admin de unidade só é definido pelo admin geral.' using errcode='42501';
    end if;
    if new.perfil_id is distinct from old.perfil_id or new.unidade_id is distinct from old.unidade_id then
      raise exception 'Vínculo não pode ser transferido.' using errcode='42501';
    end if;
  end if;
  if new.status='aprovado' and new.cargo <> 'professor' then
    if exists(select 1 from public.perfil_unidades where perfil_id=new.perfil_id and id<>new.id and status='aprovado') then
      raise exception 'Coordenador(a), orientador(a) e admin de unidade pertencem a uma unidade só.' using errcode='42501';
    end if;
  end if;
  if tg_op='UPDATE' and new.status='aprovado' and old.status<>'aprovado' then
    new.aprovado_por := auth.uid(); new.aprovado_em := now();
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_protege_vinculo on public.perfil_unidades;
create trigger trg_protege_vinculo before insert or update on public.perfil_unidades
 for each row execute function public.protege_vinculo();

create or replace function public.protege_cargo() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_admin_geral()
     and (new.admin_geral is distinct from old.admin_geral or new.cargo is distinct from old.cargo
          or new.aprovado is distinct from old.aprovado or new.sigla_colegio is distinct from old.sigla_colegio) then
    raise exception 'Apenas o admin geral pode alterar esses campos.' using errcode='42501';
  end if;
  return new;
end $$;

create or replace function public.excluir_usuario(p_id uuid) returns void language plpgsql security definer set search_path=public,auth as $$
begin
  if not public.is_admin_geral() then raise exception 'Apenas o admin geral pode excluir a conta inteira.' using errcode='42501'; end if;
  if p_id=auth.uid() then raise exception 'Você não pode excluir a si mesmo.' using errcode='42501'; end if;
  if exists(select 1 from public.perfis where id=p_id and admin_geral) then raise exception 'Admin geral não pode ser excluído por aqui.' using errcode='42501'; end if;
  delete from public.perfis where id=p_id;
  delete from auth.users where id=p_id;
end $$;

-- Validação de agendamento sem carrinho/quantidade: dia+horário+turma na unidade
create or replace function public.valida_agendamento() returns trigger language plpgsql security definer set search_path=public as $$
declare v_evento text; v_inicio time; v_horas int;
begin
  if new.status='cancelado' then return new; end if;
  if new.unidade_id is null then raise exception 'Unidade não informada.' using errcode='P0005'; end if;
  perform pg_advisory_xact_lock(hashtext(new.unidade_id::text||':'||new.data::text||':'||coalesce(new.horario_id::text,'')));
  if tg_op='INSERT' then
    select titulo into v_evento from public.eventos_especiais
     where unidade_id=new.unidade_id and data_inicio<=new.data and data_fim>=new.data limit 1;
    if v_evento is not null then raise exception 'Data bloqueada: %',v_evento using errcode='P0002'; end if;
    if new.status='aprovado' then
      select hora_inicio into v_inicio from public.horarios_aula where id=new.horario_id;
      select coalesce((config->>'bloqueio_horas')::int,24) into v_horas from public.unidades where id=new.unidade_id;
      if v_inicio is not null and ((new.data+v_inicio) at time zone 'America/Sao_Paulo') < (now()+make_interval(hours=>coalesce(v_horas,24))) then
        raise exception 'Antecedência mínima de %h.',coalesce(v_horas,24) using errcode='P0003';
      end if;
      if exists(select 1 from public.agendamentos where unidade_id=new.unidade_id and data=new.data and horario_id=new.horario_id and status='aprovado' and id<>new.id) then
        raise exception 'Já existe agendamento aprovado neste dia e horário nesta unidade.' using errcode='P0004';
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.protege_agendamento() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or public.is_admin_unidade(old.unidade_id) then return new; end if;
  if new.usuario_id is distinct from old.usuario_id or new.unidade_id is distinct from old.unidade_id
     or new.data is distinct from old.data or new.horario_id is distinct from old.horario_id
     or new.turma_id is distinct from old.turma_id or new.professor_nome is distinct from old.professor_nome then
    raise exception 'Você só pode cancelar sua solicitação.' using errcode='42501';
  end if;
  if new.status is distinct from old.status and not (new.status='cancelado' and old.status in ('pendente','aprovado')) then
    raise exception 'Transição de status não permitida.' using errcode='42501';
  end if;
  return new;
end $$;

-- RLS: recriar tudo
alter table public.unidades enable row level security;
alter table public.perfil_unidades enable row level security;
alter table public.convites_unidade enable row level security;
do $$
declare p record;
begin
  for p in select tablename,policyname from pg_policies where schemaname='public' loop
    execute format('drop policy if exists %I on public.%I',p.policyname,p.tablename);
  end loop;
end $$;

create policy un_select on public.unidades for select to anon,authenticated using (ativa or public.is_admin_geral());
create policy un_geral on public.unidades for all to authenticated using (public.is_admin_geral()) with check (public.is_admin_geral());
create policy un_admin_config on public.unidades for update to authenticated
  using (public.is_admin_unidade(id)) with check (public.is_admin_unidade(id));

create policy pu_select on public.perfil_unidades for select to authenticated
  using (perfil_id=auth.uid() or public.is_admin_unidade(unidade_id));
create policy pu_insert on public.perfil_unidades for insert to authenticated
  with check (perfil_id=auth.uid() and cargo='professor' and status='pendente');
create policy pu_update on public.perfil_unidades for update to authenticated
  using (public.is_admin_unidade(unidade_id)) with check (public.is_admin_unidade(unidade_id));
create policy pu_delete on public.perfil_unidades for delete to authenticated
  using (public.is_admin_unidade(unidade_id) and perfil_id<>auth.uid());

create policy cv_geral on public.convites_unidade for all to authenticated
  using (public.is_admin_geral()) with check (public.is_admin_geral());

create policy pf_select on public.perfis for select to authenticated
  using (id=auth.uid() or public.is_admin_geral() or exists(
    select 1 from public.perfil_unidades pu where pu.perfil_id=perfis.id and public.is_admin_unidade(pu.unidade_id)));
create policy pf_insert on public.perfis for insert to authenticated
  with check (id=auth.uid() and cargo='professor' and aprovado=false and admin_geral=false);
create policy pf_update on public.perfis for update to authenticated
  using (id=auth.uid() or public.is_admin_geral()) with check (id=auth.uid() or public.is_admin_geral());
create policy pf_delete on public.perfis for delete to authenticated using (public.is_admin_geral());

create policy ag_select on public.agendamentos for select to authenticated using (public.tem_vinculo(unidade_id));
create policy ag_insert on public.agendamentos for insert to authenticated
  with check (usuario_id=auth.uid() and public.tem_vinculo(unidade_id));
create policy ag_update on public.agendamentos for update to authenticated
  using (usuario_id=auth.uid() or public.is_admin_unidade(unidade_id))
  with check (usuario_id=auth.uid() or public.is_admin_unidade(unidade_id));
create policy ag_delete on public.agendamentos for delete to authenticated using (public.is_admin_unidade(unidade_id));

create policy tm_select on public.turmas for select to authenticated using (public.tem_vinculo(unidade_id));
create policy tm_admin on public.turmas for all to authenticated
  using (public.is_admin_unidade(unidade_id)) with check (public.is_admin_unidade(unidade_id));
create policy hr_select on public.horarios_aula for select to authenticated using (public.tem_vinculo(unidade_id));
create policy hr_admin on public.horarios_aula for all to authenticated
  using (public.is_admin_unidade(unidade_id)) with check (public.is_admin_unidade(unidade_id));
create policy ev_select on public.eventos_especiais for select to authenticated using (public.tem_vinculo(unidade_id));
create policy ev_admin on public.eventos_especiais for all to authenticated
  using (public.is_admin_unidade(unidade_id)) with check (public.is_admin_unidade(unidade_id));

create policy bn_select on public.banners for select to anon,authenticated using (true);
create policy bn_geral on public.banners for all to authenticated using (public.is_admin_geral()) with check (public.is_admin_geral());
create policy cfg_select on public.configuracoes_site for select to anon,authenticated using (true);
create policy cfg_geral on public.configuracoes_site for all to authenticated using (public.is_admin_geral()) with check (public.is_admin_geral());
create policy tt_select on public.tentativas_agendamento for select to authenticated
  using (public.is_admin_geral() or (unidade_id is not null and public.is_admin_unidade(unidade_id)));
create policy cr_geral on public.carrinhos for all to authenticated using (public.is_admin_geral()) with check (public.is_admin_geral());
create policy cb_geral on public.chromebooks for all to authenticated using (public.is_admin_geral()) with check (public.is_admin_geral());

-- Views do calendário: só logado, respeitando RLS (security_invoker)
drop view if exists public.agenda_publica;
drop view if exists public.agenda_completa;
create view public.agenda_completa with (security_invoker=true) as
 select a.id,a.unidade_id,a.data,a.periodo,a.horario_id,a.status,a.professor_nome,a.sala,t.nome as turma_nome
 from public.agendamentos a left join public.turmas t on t.id=a.turma_id
 where a.status<>'cancelado';
create view public.agenda_publica with (security_invoker=true) as
 select unidade_id,data,periodo,horario_id,status from public.agendamentos where status<>'cancelado';

-- Grants
revoke all on all tables in schema public from anon;
grant select on public.unidades,public.banners,public.configuracoes_site to anon;
grant select,insert,update,delete on public.unidades,public.perfil_unidades,public.convites_unidade,public.perfis,
 public.agendamentos,public.turmas,public.horarios_aula,public.eventos_especiais,public.banners,
 public.configuracoes_site,public.carrinhos,public.chromebooks to authenticated;
grant select on public.tentativas_agendamento,public.agenda_completa,public.agenda_publica to authenticated;
grant all on all tables in schema public to service_role;
grant execute on function public.excluir_usuario(uuid) to authenticated;

commit;
select sigla,nome from public.unidades order by sigla;

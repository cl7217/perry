-- PERRY normalized database architecture
create extension if not exists pgcrypto;

drop table if exists public.payments cascade;
drop table if exists public.contracts cascade;
drop table if exists public.property_tenants cascade;
drop table if exists public.property_contacts cascade;
drop table if exists public.utility_assignments cascade;
drop table if exists public.tenants cascade;
drop table if exists public.properties cascade;
drop table if exists public.owners cascade;

create table public.owners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''), phone text, email text, notes text,
  created_at timestamptz not null default now()
);
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on update cascade on delete restrict,
  name text not null check (btrim(name) <> ''), address text not null check (btrim(address) <> ''),
  city text, owner_rent numeric(12,2) not null default 0 check (owner_rent >= 0), notes text,
  created_at timestamptz not null default now()
);
create table public.property_contacts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on update cascade on delete cascade,
  name text not null check (btrim(name) <> ''), phone text, role text, notes text,
  created_at timestamptz not null default now()
);
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''), phone text, email text, notes text,
  created_at timestamptz not null default now()
);
create table public.property_tenants (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on update cascade on delete cascade,
  tenant_id uuid not null references public.tenants(id) on update cascade on delete restrict,
  employee_count integer not null default 0 check (employee_count >= 0),
  rent_per_employee numeric(12,2) not null default 0 check (rent_per_employee >= 0),
  start_date date not null, end_date date, notes text,
  created_at timestamptz not null default now(),
  constraint property_tenant_dates_valid check (end_date is null or end_date >= start_date),
  constraint property_tenant_unique_period unique (property_id, tenant_id, start_date)
);
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on update cascade on delete cascade,
  property_tenant_id uuid references public.property_tenants(id) on update cascade on delete cascade,
  contract_type text not null check (contract_type in ('landlord','tenant')),
  file_path text, contract_start date not null, contract_end date, notes text,
  created_at timestamptz not null default now(),
  constraint contract_dates_valid check (contract_end is null or contract_end >= contract_start),
  constraint tenant_contract_requires_property_tenant check (
    (contract_type='tenant' and property_tenant_id is not null)
    or (contract_type='landlord' and property_tenant_id is null)
  )
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts(id) on update cascade on delete cascade,
  amount numeric(12,2) not null check (amount >= 0), due_date date not null,
  paid_at timestamptz, status text not null default 'pending'
    check (status in ('pending','paid','partial','overdue','cancelled')),
  description text, notes text, created_at timestamptz not null default now(),
  constraint payment_paid_consistency check ((status='paid' and paid_at is not null) or status <> 'paid')
);
create table public.utility_assignments (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on update cascade on delete cascade,
  utility_type text not null check (utility_type in ('electricity','water','gas','arnona')),
  payer_type text not null check (payer_type in ('owner','tenant','company','other')),
  payer_name text, notes text, created_at timestamptz not null default now(),
  constraint utility_assignment_unique unique (property_id, utility_type)
);

create index properties_owner_idx on public.properties(owner_id);
create index properties_city_idx on public.properties(city);
create index property_contacts_property_idx on public.property_contacts(property_id);
create index property_tenants_property_idx on public.property_tenants(property_id);
create index property_tenants_tenant_idx on public.property_tenants(tenant_id);
create index contracts_property_idx on public.contracts(property_id);
create index contracts_property_tenant_idx on public.contracts(property_tenant_id);
create index payments_contract_idx on public.payments(contract_id);
create index payments_due_date_idx on public.payments(due_date);
create index utility_assignments_property_idx on public.utility_assignments(property_id);

alter table public.owners enable row level security;
alter table public.properties enable row level security;
alter table public.property_contacts enable row level security;
alter table public.tenants enable row level security;
alter table public.property_tenants enable row level security;
alter table public.contracts enable row level security;
alter table public.payments enable row level security;
alter table public.utility_assignments enable row level security;

do $$ declare t text; begin
  foreach t in array array['owners','properties','property_contacts','tenants','property_tenants','contracts','payments','utility_assignments'] loop
    execute format('create policy "Allow public read %s" on public.%I for select using (true)', t, t);
    execute format('create policy "Allow public insert %s" on public.%I for insert with check (true)', t, t);
    execute format('create policy "Allow public update %s" on public.%I for update using (true)', t, t);
    execute format('create policy "Allow public delete %s" on public.%I for delete using (true)', t, t);
  end loop;
end $$;

insert into storage.buckets (id, name, public) values ('contracts','contracts',true)
on conflict (id) do update set public=true;
do $$ begin create policy "Public contract upload" on storage.objects for insert to public with check (bucket_id='contracts'); exception when duplicate_object then null; end $$;
do $$ begin create policy "Public contract read" on storage.objects for select to public using (bucket_id='contracts'); exception when duplicate_object then null; end $$;
do $$ begin create policy "Public contract delete" on storage.objects for delete to public using (bucket_id='contracts'); exception when duplicate_object then null; end $$;

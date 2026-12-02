-- NILLOC PSRM - initial database setup
-- Run in Supabase SQL Editor on a NEW project.
-- Before real patient data: review privacy, access, retention and clinical approval procedures.

create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Staff',
  role text not null default 'viewer' check (role in ('admin','nurse','viewer')),
  created_at timestamptz not null default now()
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  patient_number text unique not null,
  surname text not null,
  other_names text,
  age integer check (age between 0 and 120),
  gender text check (gender in ('Male','Female','Other','Not specified')),
  email text,
  whatsapp_number text,
  email_consent boolean not null default false,
  whatsapp_consent boolean not null default false,
  consent_recorded_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.screenings (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id),
  screening_date timestamptz not null default now(),
  bp1_systolic numeric(6,2), bp1_diastolic numeric(6,2),
  bp2_systolic numeric(6,2), bp2_diastolic numeric(6,2),
  bp3_systolic numeric(6,2), bp3_diastolic numeric(6,2),
  final_systolic numeric(6,2), final_diastolic numeric(6,2),
  bp_classification text,
  fbs_result numeric(7,2), fbs_reference_range text,
  rbs_result_1 numeric(7,2), rbs_reference_range_1 text,
  rbs_result_2 numeric(7,2), rbs_reference_range_2 text,
  clinical_comments text,
  nurse_name text,
  authorization_status text not null default 'pending' check (authorization_status in ('pending','approved')),
  authorized_by uuid references public.profiles(id),
  authorized_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references public.profiles(id),
  action text not null,
  table_name text not null,
  record_id uuid,
  created_at timestamptz not null default now()
);

create index patients_name_idx on public.patients (surname);
create index patients_number_idx on public.patients (patient_number);
create index screenings_patient_date_idx on public.screenings (patient_id, screening_date desc);
create index screenings_status_idx on public.screenings (authorization_status);

-- Create a profile for every auth user. New users default to viewer.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name','Staff'), 'viewer');
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.current_staff_role()
returns text language sql stable security definer set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

-- Audit events are written by database triggers; clients cannot edit or delete them.
create or replace function public.log_record_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_logs(staff_id, action, table_name, record_id)
  values (
    auth.uid(), tg_op, tg_table_name,
    case when tg_op = 'DELETE' then old.id else new.id end
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger patient_audit after insert or update or delete on public.patients
for each row execute procedure public.log_record_activity();
create trigger screening_audit after insert or update or delete on public.screenings
for each row execute procedure public.log_record_activity();

alter table public.profiles enable row level security;
alter table public.patients enable row level security;
alter table public.screenings enable row level security;
alter table public.audit_logs enable row level security;

-- Profiles: users can see their own profile; admins can see all.
create policy "profile self read" on public.profiles for select to authenticated
using (id = (select auth.uid()));
create policy "admin read profiles" on public.profiles for select to authenticated
using ((select public.current_staff_role()) = 'admin');
create policy "admin manage profiles" on public.profiles for all to authenticated
using ((select public.current_staff_role()) = 'admin')
with check ((select public.current_staff_role()) = 'admin');

-- Patients: all authenticated staff can read; admin/nurse can create/update; admin can delete.
create policy "staff read patients" on public.patients for select to authenticated using (true);
create policy "clinical staff insert patients" on public.patients for insert to authenticated
with check ((select public.current_staff_role()) in ('admin','nurse'));
create policy "clinical staff update patients" on public.patients for update to authenticated
using ((select public.current_staff_role()) in ('admin','nurse'))
with check ((select public.current_staff_role()) in ('admin','nurse'));
create policy "admin delete patients" on public.patients for delete to authenticated
using ((select public.current_staff_role()) = 'admin');

-- Screenings: all authenticated staff can read; admin/nurse can create/update; admin can delete.
create policy "staff read screenings" on public.screenings for select to authenticated using (true);
create policy "clinical staff insert screenings" on public.screenings for insert to authenticated
with check ((select public.current_staff_role()) in ('admin','nurse'));
create policy "clinical staff update screenings" on public.screenings for update to authenticated
using ((select public.current_staff_role()) in ('admin','nurse'))
with check ((select public.current_staff_role()) in ('admin','nurse'));
create policy "admin delete screenings" on public.screenings for delete to authenticated
using ((select public.current_staff_role()) = 'admin');

-- Only admins can read audit logs. No client-side write policy.
create policy "admin read audit logs" on public.audit_logs for select to authenticated
using ((select public.current_staff_role()) = 'admin');

-- NOTE: For production, add database-level enforcement that only admins can approve reports,
-- prevent editing approved reports except through a controlled correction workflow,
-- validate clinical fields, and make audit_logs append-only even for database operators.

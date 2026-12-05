-- 포인트 사용(선물) 기록. 모은 포인트는 evals와 sets에서 계산하고, 쓴 포인트만 저장한다.
create table if not exists public.point_spends (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  amount int not null check (amount > 0),
  memo text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.point_spends enable row level security;
drop policy if exists ps_read on public.point_spends;
create policy ps_read on public.point_spends for select using (student_id = auth.uid() or public.is_teacher());
drop policy if exists ps_teacher_write on public.point_spends;
create policy ps_teacher_write on public.point_spends for insert with check (public.is_teacher());
drop policy if exists ps_teacher_delete on public.point_spends;
create policy ps_teacher_delete on public.point_spends for delete using (public.is_teacher());
grant select, insert, delete on public.point_spends to authenticated;
grant all on public.point_spends to service_role;

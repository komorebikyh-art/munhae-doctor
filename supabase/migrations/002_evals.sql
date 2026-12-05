-- 제출 후 AI 평가 결과. 서버(service_role)만 새로 쓰고, 학생은 자기 것 읽기, 선생님은 읽기·코멘트 고치기.
create table if not exists public.evals (
  student_id uuid not null references public.profiles(id) on delete cascade,
  set_id uuid not null references public.sets(id) on delete cascade,
  result jsonb not null,
  total int not null default 0,
  teacher_note text not null default '',
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (student_id, set_id)
);
alter table public.evals enable row level security;
drop policy if exists evals_read on public.evals;
create policy evals_read on public.evals for select using (student_id = auth.uid() or public.is_teacher());
drop policy if exists evals_teacher_update on public.evals;
create policy evals_teacher_update on public.evals for update using (public.is_teacher()) with check (public.is_teacher());
drop policy if exists evals_teacher_delete on public.evals;
create policy evals_teacher_delete on public.evals for delete using (public.is_teacher());
grant select, delete on public.evals to authenticated;
grant update (teacher_note, updated_at) on public.evals to authenticated;
grant all on public.evals to service_role;

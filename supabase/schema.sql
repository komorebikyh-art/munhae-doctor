-- 문해력닥터 DB. Supabase 대시보드 > SQL Editor에 통째로 붙여 넣고 Run.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('teacher', 'student')),
  name text not null,
  login_id text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.sets (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  article text not null,
  source text not null default '',
  grade text not null default '3~4',
  content jsonb not null,           -- vocab, quiz, topic, summary, important, learned
  published boolean not null default true,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.progress (
  student_id uuid not null references public.profiles on delete cascade,
  set_id uuid not null references public.sets on delete cascade,
  state jsonb not null default '{}',
  v_ok int not null default 0,
  q_ok int not null default 0,
  done_n int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (student_id, set_id)
);

-- 지금 로그인한 사람이 선생님인지 (RLS 안에서 재귀 없이 쓰려고 security definer)
create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'teacher');
$$;

alter table public.profiles enable row level security;
alter table public.sets enable row level security;
alter table public.progress enable row level security;

-- profiles: 자기 것은 읽기, 선생님은 모두 읽기. 쓰기는 서버(service role)만.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (id = auth.uid() or public.is_teacher());

-- sets: 선생님은 전부, 학생은 공개된 세트 읽기만
drop policy if exists sets_teacher on public.sets;
create policy sets_teacher on public.sets for all using (public.is_teacher()) with check (public.is_teacher());
drop policy if exists sets_student_read on public.sets;
create policy sets_student_read on public.sets for select using (published and auth.uid() is not null);

-- progress: 학생은 자기 것만 읽고 쓰기, 선생님은 모두 읽기·삭제
drop policy if exists progress_own on public.progress;
create policy progress_own on public.progress for all using (student_id = auth.uid()) with check (student_id = auth.uid());
drop policy if exists progress_teacher_read on public.progress;
create policy progress_teacher_read on public.progress for select using (public.is_teacher());
drop policy if exists progress_teacher_delete on public.progress;
create policy progress_teacher_delete on public.progress for delete using (public.is_teacher());

-- 테이블 접근 권한 (새 Supabase 프로젝트는 자동으로 주지 않음). 실제로 볼 수 있는 행은 위 RLS가 정한다.
grant usage on schema public to authenticated, service_role;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.sets, public.progress to authenticated;
grant all on public.profiles, public.sets, public.progress to service_role;
grant execute on function public.is_teacher() to authenticated;

-- 002: 제출 후 AI 평가 (supabase/migrations/002_evals.sql과 같음)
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
-- 세트를 받을 학생. null이면 전체 학생, 배열이면 그 학생들만 볼 수 있다.
alter table public.sets add column if not exists assignees uuid[];
drop policy if exists sets_student_read on public.sets;
create policy sets_student_read on public.sets for select
  using (published and auth.uid() is not null and (assignees is null or auth.uid() = any(assignees)));
-- 토론 '질문 도우미' 기록(횟수 제한·선생님 확인용). 서버만 쓰고, 학생은 자기 것, 선생님은 전부 읽기.
create table if not exists public.qa_log (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(id) on delete cascade,
  set_id uuid not null references public.sets(id) on delete cascade,
  question text not null,
  answer text not null default '',
  created_at timestamptz not null default now()
);
alter table public.qa_log enable row level security;
drop policy if exists qa_read on public.qa_log;
create policy qa_read on public.qa_log for select using (student_id = auth.uid() or public.is_teacher());
grant select on public.qa_log to authenticated;
grant all on public.qa_log to service_role;

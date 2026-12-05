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

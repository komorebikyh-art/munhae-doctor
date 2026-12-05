-- 세트를 받을 학생. null이면 전체 학생, 배열이면 그 학생들만 볼 수 있다.
alter table public.sets add column if not exists assignees uuid[];
drop policy if exists sets_student_read on public.sets;
create policy sets_student_read on public.sets for select
  using (published and auth.uid() is not null and (assignees is null or auth.uid() = any(assignees)));

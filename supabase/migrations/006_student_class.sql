-- 학생 반(초급·중급·고급) (2026-12-07 코모 요청). Supabase > SQL Editor에서 Run.
alter table public.profiles add column if not exists klass text check (klass in ('초급', '중급', '고급'));

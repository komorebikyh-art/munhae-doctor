# 문해력닥터

이음과지음학원 COGITO 문해력 수업 복습 앱.
선생님이 어린이 신문 기사를 붙여 넣으면 AI가 복습 세트(낱말, 내용 확인, 주제, 요약, 중요한 점, 배운 점)를 만들고,
학생은 집이나 학원에서 자기 계정으로 로그인해 풀어요. 선생님은 학생별 결과를 봐요.

- 화면: Vite + 순수 JavaScript (`index.html`, `src/`)
- 로그인·DB: Supabase (`supabase/schema.sql`)
- 서버(AI 호출, 학생 계정 만들기): Vercel 함수 (`api/`)
- AI: Claude API (`claude-opus-5-5`)

기사 본문은 로그인한 학원 학생과 선생님에게만 보여요. 공개 페이지로 노출되지 않아요.

## 처음 설정 (한 번만, 약 30분)

### 1. Supabase
1. https://supabase.com 에서 가입하고 새 프로젝트를 만들어요. 지역은 Northeast Asia (Seoul).
2. 왼쪽 **SQL Editor**에서 `supabase/schema.sql` 내용을 통째로 붙여 넣고 **Run**.
3. **Authentication > Sign In / Providers**에서 **Allow new users to sign up**을 꺼요. 계정은 선생님 화면에서만 만들어져요.
4. **Authentication > Users > Add user**로 선생님 계정(이메일, 비밀번호)을 만들고, **Auto Confirm User**를 켜요.
5. SQL Editor에서 아래를 실행해 그 계정을 선생님으로 등록해요 (이메일과 이름만 바꿔서).
   ```sql
   insert into public.profiles (id, role, name)
   select id, 'teacher', '김요한' from auth.users where email = 'teacher@example.com';
   ```
6. **Project Settings > API**에서 Project URL, `anon` key, `service_role` key를 복사해 둬요.

### 2. Claude API 키
https://console.anthropic.com 에서 API 키를 만들고 결제 수단을 등록해요.
(세트 하나 만드는 데 대략 몇십 원~백 원대 비용이 들어요.)

### 3. Vercel
1. https://vercel.com 에 GitHub 계정으로 가입하고 **Add New > Project**에서 이 저장소를 가져와요.
2. **Environment Variables**에 `.env.example`의 값을 모두 넣어요.
   - `VITE_` 로 시작하는 값: Supabase URL, anon key, 학생 도메인
   - 서버 전용: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `STUDENT_EMAIL_DOMAIN`
   - `STUDENT_EMAIL_DOMAIN`과 `VITE_STUDENT_EMAIL_DOMAIN`은 같은 값이어야 해요. 기본값 `students.example.com`을 그대로 써도 돼요.
3. **Deploy**. 나온 주소(예: `munhae-doctor.vercel.app`)로 들어가 '선생님' 탭에서 로그인해요.

## 쓰는 법
- 선생님: 기사 붙여넣기 → 학습 세트 만들기 → 확인·고치기 → 저장. '학생 계정' 탭에서 학생 아이디와 6자리 비밀번호를 만들어 아이에게 알려 줘요.
- 학생: 같은 주소에서 '학생' 탭 → 아이디·비밀번호 → 기사 고르기 → 7단계 풀기. 쓰는 동안 자동 저장돼요.
- 결과: 선생님 화면의 세트마다 '학생 결과'.

## 로컬에서 돌려 보기
```bash
npm install
cp .env.example .env   # 값 채우기
npx vercel dev         # 화면과 api/ 함수를 함께 띄움
```

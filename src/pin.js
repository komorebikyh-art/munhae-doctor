// 학생 비밀번호 = 학원 출결번호(숫자 4자리). 로그인 시스템은 6자 이상을 요구해서 뒤에 정해진 글자를 붙여 저장한다.
// 예전에 만든 숫자 6자리 비밀번호는 그대로 쓴다.
export const okPin = (p) => /^\d{4}$/.test(p) || /^\d{6}$/.test(p);
export const pinToPassword = (p) => (/^\d{4}$/.test(p) ? `${p}#cogito` : p);

// 한국어 조사 고르기. 받침 있으면 a, 없으면 b(이/가, 은/는).
// 한글은 마지막 글자의 받침, 영문은 알파벳 이름의 마지막 소리(L·M·N·R만 받침 있음: 엘·엠·엔·알),
// 숫자는 읽는 소리(0 영·1 일·3 삼·6 육·7 칠·8 팔은 받침 있음)로 정한다.

const LATIN_BATCHIM = new Set(["L", "M", "N", "R"]);
const DIGIT_BATCHIM = new Set(["0", "1", "3", "6", "7", "8"]);

/** 끝 글자의 받침 여부. 판단할 수 없는 글자면 null. */
function hasBatchim(word: string): boolean | null {
  // 뒤쪽 공백·닫는 괄호·구두점은 건너뛰고 마지막 글자를 본다.
  const trimmed = word.replace(/[\s)\]}>"'’”.,!?·…]+$/u, "");
  if (!trimmed) return null;
  const ch = trimmed[trimmed.length - 1];
  const c = ch.charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 !== 0;
  if (/[A-Za-z]/.test(ch)) return LATIN_BATCHIM.has(ch.toUpperCase());
  if (/[0-9]/.test(ch)) return DIGIT_BATCHIM.has(ch);
  return null;
}

export function josa(word: string, a: string, b: string): string {
  const has = hasBatchim(word);
  if (has === null) return `${a}(${b})`;
  return has ? a : b;
}

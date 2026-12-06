import { test } from "node:test";
import assert from "node:assert/strict";
import { josa } from "./josa.ts";

const eunNeun = (w: string) => josa(w, "은", "는");

test("영문 약어 끝은 읽는 소리로 정한다(ECA는, SECA는)", () => {
  assert.equal(eunNeun("중국 장강 하구 ECA"), "는");
  assert.equal(eunNeun("지중해 SECA"), "는");
});

test("영문 L·M·N·R 끝은 받침이 있다", () => {
  for (const w of ["NL", "ABM", "RUN", "CAR", "sul"]) assert.equal(eunNeun(w), "은", w);
});

test("한글은 받침으로 정한다", () => {
  assert.equal(eunNeun("발트해"), "는");
  assert.equal(eunNeun("북해"), "는");
  assert.equal(eunNeun("동해안"), "은");
  assert.equal(josa("부산호", "이", "가"), "가");
  assert.equal(josa("한강", "이", "가"), "이");
});

test("숫자는 읽는 소리로 정한다", () => {
  assert.equal(eunNeun("구역 1"), "은");
  for (const d of ["0", "1", "3", "6", "7", "8"]) assert.equal(eunNeun(`구역 ${d}`), "은", d);
  for (const d of ["2", "4", "5", "9"]) assert.equal(eunNeun(`구역 ${d}`), "는", d);
});

test("뒤따르는 공백·괄호는 건너뛰고, 판단 못 하면 a(b) 꼴로 둔다", () => {
  assert.equal(eunNeun("발트해 (ECA) "), "는");
  assert.equal(eunNeun("구역 1)"), "은");
  assert.equal(eunNeun(""), "은(는)");
  assert.equal(eunNeun("★"), "은(는)");
});

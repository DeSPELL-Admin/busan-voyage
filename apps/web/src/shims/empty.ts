// 브라우저 번들에서 Node 내장 모듈 자리에 넣는 빈 모듈(next.config.ts turbopack.resolveAlias).
// @anchor-lang/core 브라우저 번들이 NodeWallet(ANCHOR_WALLET 파일 읽기) 안에서 require("fs")를 부른다.
// 화면은 NodeWallet을 쓰지 않으므로(서명은 지갑) 그 길은 브라우저에서 불리지 않는다.
export {};

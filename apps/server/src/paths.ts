import { fileURLToPath } from "node:url";
import path from "node:path";

/**
 * 레포의 data/ 폴더. src/와 dist/는 깊이가 같아 같은 상대 경로로 닿는다.
 * 다른 곳에 두면 DATA_DIR로 넘긴다(예: 컨테이너).
 */
export function dataDir(): string {
  return process.env.DATA_DIR || fileURLToPath(new URL("../../../data/", import.meta.url));
}

export const dataPath = (...parts: string[]) => path.join(dataDir(), ...parts);

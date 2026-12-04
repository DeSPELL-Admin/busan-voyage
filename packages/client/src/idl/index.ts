import { convertIdlToCamelCase, type Idl } from "@anchor-lang/core";

import { RAW_IDL } from "./idl.js";
import type { LeaseMonitor } from "./lease_monitor.js";

export { RAW_IDL };
export type { LeaseMonitor };

/** camelCase로 바꾼 IDL. `new Program(IDL, provider)`나 BorshCoder에 그대로 넣는다. */
export const IDL = convertIdlToCamelCase(RAW_IDL as unknown as Idl) as unknown as LeaseMonitor;

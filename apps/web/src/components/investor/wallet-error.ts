"use client";

import { createContext, useContext } from "react";

export const WalletErrorContext = createContext<{ error: string | null; clear(): void }>({ error: null, clear() {} });

export const useWalletError = () => useContext(WalletErrorContext);

"use client";

import { createContext, useContext, useRef, type ReactNode } from "react";

export type DraftValues = Record<string, { solicitado: string; previsao: string; justificativa: string }>;
type DraftStore = { get: (key: string) => DraftValues | undefined; set: (key: string, values: DraftValues) => void; clear: (key: string) => void };

const Context = createContext<DraftStore | null>(null);

export function PedidoDraftProvider({ children }: { children: ReactNode }) {
  const values = useRef(new Map<string, DraftValues>());
  const store = useRef<DraftStore>({
    get: (key) => values.current.get(key),
    set: (key, draft) => { values.current.set(key, draft); },
    clear: (key) => { values.current.delete(key); },
  });
  return <Context.Provider value={store.current}>{children}</Context.Provider>;
}

export function usePedidoDrafts() {
  const store = useContext(Context);
  if (!store) throw new Error("Contexto de pedido indisponível");
  return store;
}

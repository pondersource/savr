import React, { createContext, useContext, useEffect, useState } from "react";
import type { SavrClient } from "../src/utils/sync/storage";
import { init } from "./storage";

const empty = {
  client: null as SavrClient | null,
  remoteStorage: null,
  widget: null,
  connected: true,
};
const storage = createContext(empty);

export function RemoteStorageProvider({ children }: { children: React.ReactNode }) {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    void init().then(({ client }) => setValue({ ...empty, client }));
  }, []);

  return <storage.Provider value={value}>{children}</storage.Provider>;
}

export function useRemoteStorage() {
  return useContext(storage);
}

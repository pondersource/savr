import React from "react";
import { createRoot } from "react-dom/client";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import i18next from "i18next";
import { createRouter } from "../src/router";
import { configureSessionDatabase } from "../src/utils/db";
import { connectBrowserState, type AtomicBrowserUI } from "../src/utils/browserState";
import { getLanguageFromCookie } from "../src/utils/cookies";
import "../src/i18n";
import appStyles from "../src/styles/app.css?inline";
import { configureDrive } from "./storage";
import type { DriveStore } from "./driveStorage";

export async function view({ root, store }: {
  root: Element;
  store: DriveStore & { ui?: AtomicBrowserUI };
}) {
  await connectBrowserState(store.ui);
  const language = getLanguageFromCookie();
  if (language) await i18next.changeLanguage(language);
  configureSessionDatabase({ indexedDB, IDBKeyRange });
  await configureDrive(store);

  const css = document.createElement("style");
  css.textContent = appStyles;
  const container = document.createElement("div");
  root.replaceChildren(css, container);
  const router = createRouter(createMemoryHistory());
  await router.load();
  const app = createRoot(container);
  app.render(<RouterProvider router={router} />);

  return () => app.unmount();
}

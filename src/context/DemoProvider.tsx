"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Settings of a demo instance that the browser needs. */
export type DemoInfo = { resetIntervalMinutes: number };

const DemoContext = createContext<DemoInfo | null>(null);

/** Set by the dashboard layout on demo instances. */
export function DemoProvider({
  demo,
  children,
}: {
  demo: DemoInfo | null;
  children: ReactNode;
}) {
  return <DemoContext.Provider value={demo}>{children}</DemoContext.Provider>;
}

/** The demo settings, or null when the instance is not a demo. */
export function useDemo() {
  return useContext(DemoContext);
}

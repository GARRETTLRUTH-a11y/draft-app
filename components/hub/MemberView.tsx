"use client";
import { createContext, useContext } from "react";
export const MemberView = createContext(false);
export const useMemberView = () => useContext(MemberView);
export function MemberProvider({
  value,
  children,
}: {
  value: boolean;
  children: React.ReactNode;
}) {
  return <MemberView.Provider value={value}>{children}</MemberView.Provider>;
}

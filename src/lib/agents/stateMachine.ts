export type LifecycleState =
  | "DISCOVERED" | "SCREENED" | "ANALYZED" | "CROSS_VALIDATED" | "RISK_CHECKED"
  | "APPROVED" | "REJECTED" | "WATCHING" | "PAPER_EXECUTION" | "AUTHORIZED_EXECUTION"
  | "MONITORING" | "EXITED" | "JOURNALED" | "PERFORMANCE_REVIEWED";

const ALLOWED: Record<LifecycleState, LifecycleState[]> = {
  DISCOVERED: ["SCREENED"],
  SCREENED: ["ANALYZED"],
  ANALYZED: ["CROSS_VALIDATED"],
  CROSS_VALIDATED: ["RISK_CHECKED"],
  RISK_CHECKED: ["APPROVED", "REJECTED"],
  APPROVED: ["WATCHING"],
  REJECTED: [],
  WATCHING: ["PAPER_EXECUTION", "AUTHORIZED_EXECUTION"],
  PAPER_EXECUTION: ["MONITORING"],
  AUTHORIZED_EXECUTION: ["MONITORING"],
  MONITORING: ["EXITED"],
  EXITED: ["JOURNALED"],
  JOURNALED: ["PERFORMANCE_REVIEWED"],
  PERFORMANCE_REVIEWED: [],
};

export function canTransition(from: LifecycleState, to: LifecycleState): boolean {
  return ALLOWED[from]?.includes(to) ?? false;
}

export function transition(from: LifecycleState, to: LifecycleState): LifecycleState {
  if (!canTransition(from, to)) throw new Error(`Invalid transition ${from} -> ${to}`);
  return to;
}
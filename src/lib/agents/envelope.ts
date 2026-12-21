export type DataStatus = "FRESH" | "DELAYED" | "CACHED_NOT_LIVE" | "UNAVAILABLE";
export type AgentStatus = "OK" | "DEGRADED" | "FAILED" | "VETOED";

export interface AgentEnvelope<T = unknown> {
  agent_id: string;
  run_id: string;
  idempotency_key: string;
  timestamp_utc: string;
  data_status: DataStatus;
  confidence: number;
  status: AgentStatus;
  payload: T;
  errors: string[];
}

export function makeEnvelope<T>(
  agent_id: string,
  run_id: string,
  idempotency_key: string,
  data_status: DataStatus,
  payload: T,
  confidence = 1,
  status: AgentStatus = "OK",
  errors: string[] = []
): AgentEnvelope<T> {
  return {
    agent_id,
    run_id,
    idempotency_key,
    timestamp_utc: new Date().toISOString(),
    data_status,
    confidence,
    status,
    payload,
    errors,
  };
}
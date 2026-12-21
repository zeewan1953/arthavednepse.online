export type Task = { id: string; agent: string; payload: unknown; runId: string };

const q: Task[] = [];

export function enqueue(task: Task): void { q.push(task); }
export function dequeue(): Task | undefined { return q.shift(); }
export function queueSize(): number { return q.length; }
export function clearQueue(): void { q.length = 0; }
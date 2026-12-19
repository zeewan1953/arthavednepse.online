import type { AtharvSkill, AtharvSkillResult } from "../types";

const skills = new Map<string, AtharvSkill>();

export function registerSkill(skill: AtharvSkill): void {
  if (skills.has(skill.id)) {
    throw new Error(`Skill already registered: ${skill.id}`);
  }
  skills.set(skill.id, { ...skill, enabled: skill.enabled ?? true, status: skill.status ?? "enabled" });
}

export function unregisterSkill(id: string): boolean {
  return skills.delete(id);
}

export function getSkill(id: string): AtharvSkill | undefined {
  return skills.get(id);
}

export function listSkills(): AtharvSkill[] {
  return [...skills.values()];
}

export function setSkillEnabled(id: string, enabled: boolean): boolean {
  const s = skills.get(id);
  if (!s) return false;
  s.enabled = enabled;
  s.status = enabled ? "enabled" : "disabled";
  return true;
}

export function setSkillError(id: string, error: string): boolean {
  const s = skills.get(id);
  if (!s) return false;
  s.status = "error";
  s.error = error;
  return true;
}

export function clearSkillError(id: string): boolean {
  const s = skills.get(id);
  if (!s) return false;
  s.error = undefined;
  s.status = s.enabled ? "enabled" : "disabled";
  return true;
}

export async function runSkill<T = unknown>(
  id: string,
  runner: (skill: AtharvSkill) => Promise<T>,
): Promise<AtharvSkillResult<T>> {
  const skill = skills.get(id);
  if (!skill) {
    return { skillId: id, ok: false, error: "skill not found", ranAt: Date.now() };
  }
  if (!skill.enabled) {
    return { skillId: id, ok: false, error: "skill disabled", ranAt: Date.now() };
  }
  try {
    const output = await runner(skill);
    skill.lastRun = Date.now();
    clearSkillError(id);
    return { skillId: id, ok: true, output, ranAt: Date.now() };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    setSkillError(id, msg);
    return { skillId: id, ok: false, error: msg, ranAt: Date.now() };
  }
}

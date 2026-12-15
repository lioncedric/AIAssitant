import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as z from 'zod';
import { SKILL_NAME_RE, type Skill } from '@aiassistant/shared';
import { SKILLS_DIR } from './config';
import { textResult, type ToolDef } from './tools';

/**
 * Skills de l'assistant, au format natif de Claude Code : `agent/.claude/skills/<nom>/SKILL.md`
 * (frontmatter `name` + `description`, puis les instructions en Markdown). Le SDK les découvre
 * lui-même et le modèle les charge avec l'outil Skill quand la description correspond à la demande.
 *
 * L'écran visé est noté en tête de la description (« [Écran: pricing] … ») : c'est ce que voit
 * le modèle pour choisir la skill.
 */

const SCREEN_PREFIX = /^\[Écran: ([a-z0-9-]+)\]\s*/;
let version = 0;
/** Skills connues (tenu à jour par listSkills / saveSkill / deleteSkill). */
let known: Skill[] = [];
const listeners = new Set<() => void>();

/** Incrémenté à chaque modification : les sessions redémarrent pour voir les nouvelles skills. */
export function skillsVersion(): number {
  return version;
}

/** Skills à activer dans le SDK : seulement les nôtres (pas les skills intégrées à Claude Code). */
export function skillNames(): string[] {
  return known.map((s) => s.name);
}

export const SKILLS_SERVER = 'skills';

/**
 * Équivalent de l'outil Skill de Claude Code pour les moteurs qui ne l'ont pas (Copilot) : la
 * description liste les skills, l'outil renvoie les instructions de celle demandée. Aucun outil
 * s'il n'y a pas de skill. Les sessions redémarrent quand les skills changent (skillsVersion).
 */
export function skillTools(): ToolDef[] {
  if (!known.length) return [];
  const list = known.map((s) => `- ${s.name} : ${s.screen ? `[Écran: ${s.screen}] ` : ''}${s.description}`).join('\n');
  return [
    {
      server: SKILLS_SERVER,
      name: 'load_skill',
      description: `Charge les instructions d'une skill (procédure métier écrite par les utilisateurs). Quand la description d'une skill correspond à la demande ou à l'écran affiché, charge-la et suis ses instructions.\nSkills disponibles :\n${list}`,
      shape: { name: z.enum(known.map((s) => s.name) as [string, ...string[]]).describe('nom de la skill') },
      annotations: { readOnlyHint: true },
      run: async ({ name }) => {
        const skill = known.find((s) => s.name === name);
        if (!skill) return textResult(`Skill inconnue : ${String(name)}`, true);
        try {
          const text = await readFile(join(SKILLS_DIR, skill.name, 'SKILL.md'), 'utf8');
          return textResult(parseSkill(skill.name, text).body);
        } catch {
          return textResult(`Skill ${skill.name} illisible.`, true);
        }
      },
    },
  ];
}

export function onSkillsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed() {
  version++;
  for (const fn of listeners) fn();
}

export async function listSkills(): Promise<Skill[]> {
  await mkdir(SKILLS_DIR, { recursive: true });
  const entries = await readdir(SKILLS_DIR, { withFileTypes: true });
  const skills: Skill[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || !SKILL_NAME_RE.test(e.name)) continue;
    try {
      skills.push(parseSkill(e.name, await readFile(join(SKILLS_DIR, e.name, 'SKILL.md'), 'utf8')));
    } catch {
      // dossier sans SKILL.md lisible : ignoré
    }
  }
  skills.sort((a, b) => a.name.localeCompare(b.name));
  known = skills;
  return skills;
}

export async function saveSkill(skill: Skill, previousName?: string): Promise<Skill> {
  const clean = validate(skill);
  if (previousName && previousName !== clean.name) await deleteSkill(previousName, false);
  const dir = join(SKILLS_DIR, clean.name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), renderSkill(clean), 'utf8');
  await listSkills();
  changed();
  return clean;
}

export async function deleteSkill(name: string, notify = true): Promise<void> {
  if (!SKILL_NAME_RE.test(name)) throw new Error('Nom de skill invalide');
  await rm(join(SKILLS_DIR, name), { recursive: true, force: true });
  await listSkills();
  if (notify) changed();
}

function validate(s: Skill): Skill {
  const name = String(s.name ?? '').trim();
  const description = String(s.description ?? '').replace(/\s+/g, ' ').trim();
  const body = String(s.body ?? '').trim();
  const screen = s.screen ? String(s.screen).trim() : null;
  if (!SKILL_NAME_RE.test(name)) throw new Error('Nom invalide : minuscules, chiffres et tirets uniquement (64 caractères max).');
  if (!description) throw new Error('La description est obligatoire : c\'est elle qui dit au bot quand utiliser la skill.');
  if (description.length > 900) throw new Error('Description trop longue (900 caractères max).');
  if (!body) throw new Error('Les instructions sont obligatoires.');
  if (body.length > 20_000) throw new Error('Instructions trop longues (20 000 caractères max).');
  if (screen && !/^[a-z0-9-]+$/.test(screen)) throw new Error('Écran invalide.');
  return { name, description, body, screen };
}

function renderSkill(s: Skill): string {
  const description = (s.screen ? `[Écran: ${s.screen}] ` : '') + s.description;
  return `---\nname: ${s.name}\ndescription: ${JSON.stringify(description)}\n---\n\n${s.body}\n`;
}

function parseSkill(dirName: string, text: string): Skill {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) return { name: dirName, description: '', screen: null, body: text.trim() };
  const meta: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('"')) {
      try {
        v = JSON.parse(v);
      } catch {
        v = v.slice(1, -1);
      }
    }
    meta[kv[1]] = v;
  }
  let description = meta.description ?? '';
  let screen: string | null = null;
  const sm = SCREEN_PREFIX.exec(description);
  if (sm) {
    screen = sm[1];
    description = description.slice(sm[0].length);
  }
  return { name: dirName, description, screen, body: m[2].trim() };
}

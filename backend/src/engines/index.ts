import { CONFIG } from '../config';
import { claudeEngine } from './claude';
import { copilotEngine } from './copilot';
import type { Engine } from './types';

export type { Engine, Runner, RunnerHost, RunnerOptions } from './types';
export { mountMcp } from './mcpHttp';

/** Moteur choisi par AI_ENGINE (claude par défaut). */
export const engine: Engine = CONFIG.engine === 'copilot' ? copilotEngine : claudeEngine;

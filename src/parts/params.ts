import type { Params } from '../core/model';
import type { ParamDef } from './types';

export const len = (key: string, label: string, value: number, min = 0.1, max = 100000): ParamDef =>
  ({ key, label, kind: 'length', default: value, min, max });
export const count = (key: string, label: string, value: number, min: number, max: number): ParamDef =>
  ({ key, label, kind: 'count', default: value, min, max });
export const num = (key: string, label: string, value: number, min: number, max: number, unit = ''): ParamDef =>
  ({ key, label, kind: 'number', default: value, min, max, unit });
export const angle = (key: string, label: string, value: number, min: number, max: number): ParamDef =>
  ({ key, label, kind: 'angle', default: value, min, max });
export const choice = (key: string, label: string, choices: readonly string[], value = choices[0]): ParamDef =>
  ({ key, label, kind: 'choice', default: value, choices });
export const flag = (key: string, label: string, value: boolean): ParamDef => ({ key, label, kind: 'flag', default: value });

export const n = (params: Params, key: string): number => Number(params[key]);
export const s = (params: Params, key: string): string => String(params[key]);

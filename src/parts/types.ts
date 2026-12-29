import type { BufferGeometry } from 'three';
import type { Params, Vec3, WorkspaceId } from '../core/model';

export type ParamKind = 'length' | 'number' | 'angle' | 'count' | 'choice' | 'flag' | 'text';

export interface ParamDef {
  readonly key: string;
  readonly label: string;
  readonly kind: ParamKind;
  readonly default: number | string | boolean;
  readonly min?: number;
  readonly max?: number;
  readonly choices?: readonly string[];
  readonly unit?: string;
}

export type PinKind =
  | 'power-out' | 'power-in' | 'ground' | 'io' | 'input' | 'output' | 'passive' | 'control' | 'nc';

export interface PinDef {
  readonly name: string;
  readonly number: number;
  readonly kind: PinKind;
  /** Voltage this pin supplies (power-out) or its logic level (io, output). */
  readonly volts?: number;
  /** Safe voltage range for a power input or signal input. */
  readonly min?: number;
  readonly max?: number;
  readonly note?: string;
  /** Pins sharing a net name are joined inside the part, like a breadboard row. */
  readonly internal?: string;
  readonly position: Vec3;
}

/** A place where another part can attach, such as a pipe end. */
export interface PortDef {
  readonly name: string;
  readonly position: Vec3;
  readonly direction: Vec3;
}

export interface Piece {
  readonly geometry: BufferGeometry;
  /** Fixed colour for multi-colour parts. Without one, the part's material decides. */
  readonly color?: number;
}

/** How a part appears in the schematic and in circuit simulation. */
export type SymbolKind =
  | 'block' | 'resistor' | 'capacitor' | 'inductor' | 'diode' | 'led' | 'zener' | 'battery' | 'npn' | 'pnp'
  | 'nmos' | 'switch' | 'none';

export interface PartDef {
  readonly type: string;
  readonly name: string;
  readonly workspaces: readonly WorkspaceId[];
  readonly category: string;
  /** Extra words that find this part in search and speech. */
  readonly keywords: readonly string[];
  readonly params: readonly ParamDef[];
  readonly material?: string;
  /** Which size setting each local axis stretches. */
  readonly axes?: { readonly x?: string; readonly y?: string; readonly z?: string };
  /** Real components have one real size and are not stretched by hand. */
  readonly fixedSize?: boolean;
  readonly knowledge?: string;
  readonly prefix?: string;
  readonly symbol?: SymbolKind;
  /** Shown next to the schematic symbol. */
  readonly value?: (params: Params) => string;
  readonly build: (params: Params) => Piece[];
  readonly pins?: (params: Params) => PinDef[];
  readonly ports?: (params: Params) => PortDef[];
  /** Plain note about what the model leaves out. */
  readonly simplification?: string;
}

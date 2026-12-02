import type { Exercise, Mesocycle, UserProfile, Workout } from "../training/types.ts";
import type { SplitTemplate } from "../splits.ts";
import type { Scope } from "./schema.ts";

export interface Preferences {
  favoriteExercises: string[];
  customExercises: Exercise[];
  customSplits: SplitTemplate[];
  onboardingComplete: boolean;
  activeWorkout: Workout | null;
}
export interface HistoryWorkout extends Omit<Workout, "mesocycleId"> { mesocycleId: string | null }
export interface Snapshot {
  revision: number;
  epoch: number;
  profile: UserProfile | null;
  preferences: Preferences;
  mesocycles: Mesocycle[];
  history: HistoryWorkout[];
}
export interface Patch {
  profile?: UserProfile | null;
  preferences?: Preferences;
  mesocycles?: Mesocycle[];
  deleteMesocycleIds?: string[];
  history?: HistoryWorkout[];
}
export interface PreparedChange {
  action: string;
  scope: Scope;
  patch: Patch;
  inverse: Patch;
  summary: string;
  warnings: string[];
  diff: { path: string; before: unknown; after: unknown }[];
  undoable: boolean;
}
export interface Identity { userId: string; credentialId: string; scopes: Scope[] }
export interface Preview extends PreparedChange { id: string; revision: number; expiresAt: string }
export interface AgentRepository {
  authenticate(): Promise<Identity>;
  snapshot(): Promise<Snapshot>;
  preview(revision: number, change: PreparedChange): Promise<Preview>;
  apply(previewId: string, idempotencyKey: string): Promise<unknown>;
  audit(limit: number): Promise<unknown>;
  undoPreview(auditId: string): Promise<Preview>;
}

export class AgentError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

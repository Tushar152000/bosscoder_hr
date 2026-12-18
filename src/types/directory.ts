import type { EmploymentType, EmployeeStatus } from '@/types/employee';
import type { TodayOccasion } from '@/lib/celebrations/today';

/** One row in the employee directory. Everyone appears exactly once. */
export interface DirectoryPerson {
  id: string;
  /** Employee code, e.g. "E042". Null until one is assigned. */
  code: string | null;
  name: string;
  email: string;
  designation: string;
  /** Empty string when not set. */
  department: string;
  avatarColor: string;
  initials: string;
  /** Display date, e.g. "12 Mar 2024". */
  joinedAt: string;
  /** ISO date for sorting. */
  joinedISO: string;
  status: EmployeeStatus;
  employmentType: EmploymentType;
  photoURL?: string | null;
  /** Null when no manager is set (or the manager isn't in this list). */
  managerId: string | null;
  managerName: string | null;
  reportsCount: number;
  /** Everyone below this person in the reporting line. */
  teamSize: number;
  isFounder: boolean;
  /** Birthday / work anniversary today (active people only). */
  occasion?: TodayOccasion | null;
  /**
   * Open review cycle progress — only sent to people who manage cycles.
   * 'none' = no form for this person in the cycle.
   */
  evals?: { self: EvalState; manager: EvalState };
}

export type EvalState = 'pending' | 'submitted' | 'none';

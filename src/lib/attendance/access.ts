import 'server-only';
import { hasAnyRole, type Role } from '@/lib/auth/roles';

/**
 * Who may use Leave / Attendance. The staged rollout is over: every employee
 * with an employee record has it, plus HR and founders (who may not have one).
 *
 * Kept as one function so the home card, /attendance and the per-employee page
 * stay in step if access ever needs narrowing again.
 */
export async function canAccessAttendance(
  roles: Role[],
  employee: { employeeId: string; department: string | null } | null,
): Promise<boolean> {
  if (hasAnyRole(roles, 'hr', 'founder')) return true;
  return employee != null;
}

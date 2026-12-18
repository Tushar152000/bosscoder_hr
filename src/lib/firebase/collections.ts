/**
 * All HR data lives in collections prefixed with `hr_` so it can co-exist
 * with the existing bosscoderplatformindia Firestore data without overlap.
 * Always reference collections through these constants.
 */
export const HR = {
  users: 'hr_users',
  employees: 'hr_employees',
  teams: 'hr_teams',
  permissions: 'hr_permissions',
  reviewCycles: 'hr_review_cycles',
  reviewSubmissions: 'hr_review_submissions',
  employmentLetters: 'hr_employment_letters',
  settings: 'hr_settings',
  notifications: 'hr_notifications',
  auditLogs: 'hr_audit_logs',
  esopPlans: 'hr_esop_plans',
  esopGrants: 'hr_esop_grants',
  documents: 'hr_documents',
  attendanceRecords: 'hr_attendance_records',
  leaveRequests: 'hr_leave_requests',
  leaveBalances: 'hr_leave_balances',
  feedback: 'hr_feedback',
  /** Employee feedback addressed to the HR team (separate from portal feedback). */
  hrFeedback: 'hr_feedback_to_hr',
  /** New-joiner onboarding forms — one per employee, doc id = employeeId. */
  onboarding: 'hr_onboarding',
  /** Payroll vault — ciphertext only; keys live in HR's browsers (see docs/payroll-vault.md). */
  payrollVaults: 'hr_payroll_vaults',
} as const;

export type HrCollection = (typeof HR)[keyof typeof HR];

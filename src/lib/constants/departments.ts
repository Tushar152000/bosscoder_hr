/**
 * Canonical department list. Matches the org structure used for review
 * assignments. To add a new department, append here — existing employees
 * keep working since `department` is still a free-text string in storage,
 * but the UI uses this list for selection and access scoping.
 */
export const DEPARTMENTS = [
  // As in the founders' employee sheet / payroll (Dec 2026).
  'Human Resources',
  'Finance',
  'Marketing',
  'Design',
  'Video Editors',
  'Sales',
  'Sales Operations',
  'Operations',
  'Product',
  'Technology',
  'Placement',
  'Placement + Tech',
  'Leadership',
  'Instructor + SDE',
  'Interns',
] as const;

/** Which company someone works for. */
export const COMPANIES = ['BCA', 'BST', 'Both'] as const;
/** Company that runs their payroll. */
export const PAYROLL_COMPANIES = ['BCA', 'BST'] as const;

export type Department = (typeof DEPARTMENTS)[number];

export function isDepartment(value: string): value is Department {
  return (DEPARTMENTS as readonly string[]).includes(value);
}

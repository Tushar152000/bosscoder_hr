import 'server-only';
import { adminDb, FieldValue } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { isDevTestAccount } from '@/lib/auth/dev-test-accounts';

export type AuditAction =
  | 'auth.login'
  | 'auth.logout'
  | 'auth.failed'
  | 'employee.create'
  | 'employee.update'
  | 'employee.delete'
  | 'employee.read_sensitive'
  | 'role.update'
  | 'permission.update'
  | 'review_cycle.create'
  | 'review_cycle.close'
  | 'review_cycle.nudge'
  | 'review.submit'
  | 'review.nudge_manager'
  | 'review.read'
  | 'offer.create'
  | 'offer.finalize'
  | 'offer.send'
  | 'offer.update'
  | 'offer.read'
  | 'leave_balance.update'
  | 'leave_balance.bulk_update'
  | 'settings.update'
  | 'slack.celebration_post'
  | 'onboarding.send'
  | 'onboarding.save'
  | 'onboarding.submit'
  | 'onboarding.verify'
  | 'onboarding.request_changes'
  | 'payroll.vault_create'
  | 'payroll.unlock'
  | 'payroll.member_request'
  | 'payroll.member_approve'
  | 'payroll.member_remove'
  | 'payroll.member_recover'
  | 'payroll.recovery_rotate'
  | 'payroll.upload'
  | 'payroll.draft_save'
  | 'payroll.master_save'
  | 'payroll.payments_save'
  | 'payroll.view'
  | 'payroll.view_person'
  | 'payroll.payslips_share'
  | 'payroll.delete'
  | 'payslip.key_register'
  | 'payslip.view';

export interface AuditEntry {
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  resource: { type: string; id: string };
  metadata?: Record<string, unknown>;
}

export async function writeAuditLog(entry: AuditEntry): Promise<void> {
  // Local-only test logins leave no trace in the shared (production) database.
  if (isDevTestAccount(entry.actorEmail)) {
    console.info('[audit:dev-test-account]', entry.action, entry.resource?.type, entry.resource?.id);
    return;
  }
  await adminDb.collection(HR.auditLogs).add({
    ...entry,
    metadata: entry.metadata ?? {},
    at: FieldValue.serverTimestamp(),
  });
}

export interface AuditEntryRead extends AuditEntry {
  id: string;
  at: FirebaseFirestore.Timestamp;
}

export async function readAuditLog(opts: {
  limit?: number;
  actorUid?: string;
  resourceType?: string;
  resourceId?: string;
} = {}): Promise<AuditEntryRead[]> {
  let q: FirebaseFirestore.Query = adminDb.collection(HR.auditLogs);
  if (opts.actorUid) q = q.where('actorUid', '==', opts.actorUid);
  if (opts.resourceType) q = q.where('resource.type', '==', opts.resourceType);
  if (opts.resourceId) q = q.where('resource.id', '==', opts.resourceId);
  q = q.orderBy('at', 'desc').limit(opts.limit ?? 100);
  const snap = await q.get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditEntryRead, 'id'>) }));
}

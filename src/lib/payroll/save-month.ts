'use client';

import { getPayslipKeysAction, savePayrollRunAction } from '@/app/(app)/payroll/actions';
import { payslipRecord, type PayrollColumns, type PayrollPayload } from './csv';
import type { PayrollEmployeeRef, PayslipUpload } from './types';
import { encryptRun, sealPayslipForEmployee, sealPayslipForHr } from './vault-crypto';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type SaveStage = 'encrypting' | 'sealing' | 'saving';

/**
 * Encrypts a month's table, builds one payslip per person (HR's copy, plus the
 * employee's own copy if they've set up access) and saves it all in one go.
 * Used by both "Upload CSV" and "Prepare payroll".
 */
export async function saveMonth(opts: {
  vaultKey: CryptoKey;
  vaultId: string;
  month: string;
  payload: PayrollPayload;
  cols: PayrollColumns;
  people: { ref: PayrollEmployeeRef; row: string[] }[];
  onStage?: (stage: SaveStage) => void;
  onSealed?: (done: number, total: number) => void;
}): Promise<{ version: number; sizeBytes: number; people: number; shared: number }> {
  const { vaultKey, vaultId, month, payload, cols, onStage, onSealed } = opts;
  onStage?.('encrypting');
  const keys = await getPayslipKeysAction();
  if (!keys.ok) throw new Error(keys.error);
  const keyOf = new Map(keys.data.map((k) => [k.employeeId, k]));
  const [{ box, sizeBytes }] = await Promise.all([encryptRun(vaultKey, vaultId, month, payload), pause(600)]);

  onStage?.('sealing');
  const people = opts.people.filter((x, i, all) => all.findIndex((y) => y.ref.employeeId === x.ref.employeeId) === i);
  onSealed?.(0, people.length);
  const slips: PayslipUpload[] = [];
  for (const { ref, row } of people) {
    const rec = payslipRecord(month, payload.headers, row, cols, ref);
    const key = keyOf.get(ref.employeeId);
    slips.push({
      employeeId: ref.employeeId,
      hrBox: await sealPayslipForHr(vaultKey, vaultId, rec),
      selfBox: key ? await sealPayslipForEmployee(rec, key, vaultId) : null,
    });
    onSealed?.(slips.length, people.length);
    if (slips.length % 12 === 0) await pause(16); // let the progress paint
  }

  onStage?.('saving');
  const [res] = await Promise.all([savePayrollRunAction({ month, box, sizeBytes, slips }), pause(500)]);
  if (!res.ok) throw new Error(res.error);
  return { version: res.data.version, sizeBytes, people: slips.length, shared: slips.filter((s) => s.selfBox).length };
}

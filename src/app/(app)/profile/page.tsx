import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { getEmployeeByUserUid } from '@/lib/firestore/employees';

/** /profile → the signed-in person's own profile page. */
export default async function MyProfileRedirect() {
  const user = await requireUser();
  const me = await getEmployeeByUserUid(user.uid);
  redirect(me ? `/directory/${me.employeeId}` : '/settings/account');
}

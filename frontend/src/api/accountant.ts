/**
 * Services API du dashboard Comptable.
 *
 * Paiements, tranches, recherches d'étudiants et synthèses
 * financières : toutes les valeurs viennent du serveur Django.
 */

import api, { listOf, type PaginatedList } from './client';
import type {
  Enrollment,
  EnrollmentFinancialSummary,
  FlatInstallment,
  Payment,
  PaymentSchedule,
  Program,
  Student,
  StudentFee,
} from './types';

/** Liste paginée de paiements (filtres : recherche, dates, statut, filière). */
export interface PaymentQuery {
  search?: string;
  status?: string;
  program?: string;
  payment_date_after?: string;
  payment_date_before?: string;
  page?: number;
  page_size?: number;
}

/** Charge une page de paiements (tri serveur : date décroissante). */
export async function fetchPayments(
  query: PaymentQuery,
): Promise<PaginatedList<Payment>> {
  const params = Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== '' && value),
  );
  const { data } = await api.get('/payments/', { params });
  return listOf<Payment>(data);
}

/** Liste des filières actives (filtre « Filière » du tableau). */
export async function fetchPrograms(): Promise<Program[]> {
  const { data } = await api.get('/programs/', {
    params: { is_active: true, page_size: 100 },
  });
  return listOf<Program>(data).results;
}

/** Recherche d'étudiants par nom, prénom ou matricule. */
export async function fetchStudents(search: string): Promise<Student[]> {
  const { data } = await api.get('/students/', {
    params: { search, page_size: 8 },
  });
  return listOf<Student>(data).results;
}

/** Filtres de tranches (échéances à surveiller). */
export interface InstallmentQuery {
  overdue?: 'true';
  due_after?: string;
  due_before?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

/** Charge une page de tranches (liste plate, suivi comptable). */
export async function fetchInstallments(
  query: InstallmentQuery,
): Promise<PaginatedList<FlatInstallment>> {
  const params = Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== '' && value),
  );
  const { data } = await api.get('/schedules/installments/', { params });
  return listOf<FlatInstallment>(data);
}

/** Inscriptions d'un étudiant (fiche financière). */
export async function fetchEnrollmentsByStudent(
  studentId: string,
): Promise<Enrollment[]> {
  const { data } = await api.get('/enrollments/', {
    params: { student: studentId, page_size: 20 },
  });
  return listOf<Enrollment>(data).results;
}

/** Synthèse financière d'une inscription (dû / payé / solde). */
export async function fetchEnrollmentSummary(
  enrollmentId: string,
): Promise<EnrollmentFinancialSummary> {
  const { data } = await api.get('/payments/summary/', {
    params: { enrollment: enrollmentId },
  });
  return data as EnrollmentFinancialSummary;
}

/** Frais affectés à une inscription. */
export async function fetchStudentFees(
  enrollmentId: string,
): Promise<StudentFee[]> {
  const { data } = await api.get('/student-fees/', {
    params: { enrollment: enrollmentId, page_size: 50 },
  });
  return listOf<StudentFee>(data).results;
}

/** Derniers paiements d'une inscription (historique). */
export async function fetchEnrollmentPayments(
  enrollmentId: string,
): Promise<Payment[]> {
  const { data } = await api.get('/payments/', {
    params: { enrollment: enrollmentId, page_size: 50 },
  });
  return listOf<Payment>(data).results;
}

/** Échéancier d'une inscription (tranches incluses), ou null. */
export async function fetchScheduleByEnrollment(
  enrollmentId: string,
): Promise<PaymentSchedule | null> {
  const { data } = await api.get('/schedules/', {
    params: { enrollment: enrollmentId, page_size: 1 },
  });
  return listOf<PaymentSchedule>(data).results[0] ?? null;
}

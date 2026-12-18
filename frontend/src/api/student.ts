import api, { listOf } from './client';
import type {
  Enrollment,
  EnrollmentFinancialSummary,
  PaymentSchedule,
  Student,
  StudentCard,
  StudentFee,
} from './types';

/**
 * Services API du dashboard ETUDIANT.
 *
 * Chaque endpoint est borné côté serveur au dossier de l'étudiant
 * connecté : `/students/`, `/enrollments/mine/`, `/payments/summary/`,
 * `/student-fees/`, `/schedules/` et `/student-cards/`.
 */

/** Dossier étudiant rattaché au compte connecté (ou null). */
export async function fetchMyStudent(): Promise<Student | null> {
  const { data } = await api.get('/students/', {
    params: { page_size: 1 },
  });
  return listOf<Student>(data).results[0] ?? null;
}

/** Inscriptions validées de l'étudiant connecté (tableau brut). */
export async function fetchMyEnrollments(): Promise<Enrollment[]> {
  const { data } = await api.get('/enrollments/mine/');
  return data as Enrollment[];
}

/** Situation financière de l'inscription (droits serveur appliqués). */
export async function fetchMyFinancialSummary(
  enrollmentId: string,
): Promise<EnrollmentFinancialSummary> {
  const { data } = await api.get('/payments/summary/', {
    params: { enrollment: enrollmentId },
  });
  return data as EnrollmentFinancialSummary;
}

/** Frais affectés à l'inscription de l'étudiant. */
export async function fetchMyFees(enrollmentId: string): Promise<StudentFee[]> {
  const { data } = await api.get('/student-fees/', {
    params: { enrollment: enrollmentId, page_size: 100 },
  });
  return listOf<StudentFee>(data).results;
}

/** Échéancier le plus récent de l'inscription, ou null. */
export async function fetchMySchedule(
  enrollmentId: string,
): Promise<PaymentSchedule | null> {
  const { data } = await api.get('/schedules/', {
    params: { enrollment: enrollmentId, page_size: 1 },
  });
  return listOf<PaymentSchedule>(data).results[0] ?? null;
}

/** Carte numérique de l'inscription de l'étudiant. */
export async function fetchMyCard(enrollmentId: string): Promise<StudentCard> {
  const { data } = await api.get('/student-cards/', {
    params: { enrollment: enrollmentId },
  });
  return data as StudentCard;
}

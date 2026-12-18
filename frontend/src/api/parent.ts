/**
 * Services API du dashboard Parent.
 *
 * Enfants, inscriptions, situation financière, échéanciers,
 * propositions et carte numérique — chaque appel est borné par le
 * serveur au périmètre du parent connecté (et au droit
 * `can_view_finances` lorsque les finances sont concernées).
 */

import api, { listOf } from './client';
import type {
  Enrollment,
  EnrollmentFinancialSummary,
  Parent,
  PaymentSchedule,
  SchedulePolicy,
  StudentCard,
} from './types';

/** Profil du parent connecté (avec ses enfants et leurs droits). */
export async function fetchMyParent(): Promise<Parent | null> {
  const { data } = await api.get('/parents/');
  return listOf<Parent>(data).results[0] ?? null;
}

/** Inscriptions validées d'un enfant (`/enrollments/mine/`). */
export async function fetchChildEnrollments(
  studentId: string,
): Promise<Enrollment[]> {
  const { data } = await api.get('/enrollments/mine/', {
    params: { student: studentId },
  });
  // Endpoint non paginé : tableau brut renvoyé par le serveur.
  return data as Enrollment[];
}

/**
 * Situation financière d'une inscription (403 serveur si le lien
 * parent n'autorise pas la consultation des finances).
 */
export async function fetchEnrollmentSummary(
  enrollmentId: string,
): Promise<EnrollmentFinancialSummary> {
  const { data } = await api.get('/payments/summary/', {
    params: { enrollment: enrollmentId },
  });
  return data as EnrollmentFinancialSummary;
}

/** Échéancier d'une inscription (le plus récent), ou null. */
export async function fetchScheduleByEnrollment(
  enrollmentId: string,
): Promise<PaymentSchedule | null> {
  const { data } = await api.get('/schedules/', {
    params: { enrollment: enrollmentId, page_size: 1 },
  });
  return listOf<PaymentSchedule>(data).results[0] ?? null;
}

/** Politique d'échéancier active d'une année (dates limites). */
export async function fetchActivePolicy(
  academicYearId: string,
): Promise<SchedulePolicy | null> {
  const { data } = await api.get('/schedule-policies/', {
    params: { academic_year: academicYearId, is_active: true },
  });
  return listOf<SchedulePolicy>(data).results[0] ?? null;
}

/** Données de la proposition envoyée au serveur. */
export interface ScheduleProposalInput {
  enrollment: string;
  installments: {
    installment_number: number;
    due_date: string;
    amount: number;
  }[];
  notes?: string;
}

/**
 * Dépose une proposition d'échéancier (POST `/schedules/`).
 * Le serveur recalcule les montants et vérifie le solde restant.
 */
export async function proposeSchedule(
  input: ScheduleProposalInput,
): Promise<PaymentSchedule> {
  const { data } = await api.post('/schedules/', input);
  return data as PaymentSchedule;
}

/** Carte numérique d'un enfant (bloc financier masqué sans droit). */
export async function fetchStudentCard(
  studentId: string,
): Promise<StudentCard> {
  const { data } = await api.get('/student-cards/', {
    params: { student: studentId },
  });
  return data as StudentCard;
}

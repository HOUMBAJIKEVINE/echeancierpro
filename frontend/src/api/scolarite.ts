import { fetchAllPages } from './pagination';
import type { Enrollment, PaymentSchedule, Student } from './types';

/**
 * Périmètre opérationnel du dashboard SCOLARITE.
 * Uniquement des endpoints autorisés au rôle SCOLARITE :
 * - `/students/` (dossiers, périmètre complet pour le staff) ;
 * - `/enrollments/` (inscriptions, sans résumé financier pour SCOLARITE) ;
 * - `/schedules/` (échéanciers en lecture pour suivre les dossiers).
 *
 * Aucun appel à `/reports/*`, `/finance/*` ni `/payments/summary/`
 * (403 pour SCOLARITE, conformément au cloisonnement serveur).
 */
export interface ScolariteData {
  students: Student[];
  enrollments: Enrollment[];
  schedules: PaymentSchedule[];
}

/** Charge le périmètre complet du dashboard SCOLARITE. */
export async function fetchScolariteData(): Promise<ScolariteData> {
  const [students, enrollments, schedules] = await Promise.all([
    fetchAllPages<Student>('/students/'),
    fetchAllPages<Enrollment>('/enrollments/'),
    fetchAllPages<PaymentSchedule>('/schedules/'),
  ]);

  return { students, enrollments, schedules };
}

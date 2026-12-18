/**
 * Types partagés de l'API ÉchéancierPro.
 *
 * Chaque type correspond exactement à la structure renvoyée par le
 * backend Django (serializers DRF — inventaire tenu dans
 * `serializers_inventory.md`). En cas de changement côté serveur,
 * c'est le seul fichier à mettre à jour pour toute l'interface.
 */

/* ======================================================================
 *  Rôles et profils
 * ==================================================================== */

/** Rôles de l'application (6). */
export type Role =
  | 'SUPERADMIN'
  | 'DIRECTEUR'
  | 'COMPTABLE'
  | 'SCOLARITE'
  | 'PARENT'
  | 'ETUDIANT';

/** Tous les rôles, pour les listes de contrôle d'accès. */
export const ALL_ROLES: Role[] = [
  'SUPERADMIN',
  'DIRECTEUR',
  'COMPTABLE',
  'SCOLARITE',
  'PARENT',
  'ETUDIANT',
];

/** Dossier étudiant rattaché au compte (MeSerializer). */
export interface StudentProfileRef {
  id: string;
  matricule: string;
  full_name: string;
}

/** Dossier parent rattaché au compte (MeSerializer). */
export interface ParentProfileRef {
  id: string;
  full_name: string;
}

/**
 * Profil utilisateur minimal utilisé par l'interface.
 * Correspond à MeSerializer (`/accounts/me/`) et à UserSerializer
 * (dans la réponse de `/auth/login/`).
 */
export interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: Role;
  phone?: string | null;
  is_active?: boolean;
  student?: StudentProfileRef | string | null;
  parent?: ParentProfileRef | string | null;
  last_login?: string | null;
  date_joined?: string;
}

/** Date-heure ISO 8601 renvoyée par DRF. */
export type IsoDateTime = string;

/** Date au format ISO (AAAA-MM-JJ) renvoyée par DRF. */
export type IsoDate = string;

/* ======================================================================
 *  Enums métier (valeurs exactes des modèles Django)
 * ==================================================================== */

export type Gender = 'M' | 'F';

export type StudentStatus = 'ACTIVE' | 'SUSPENDED' | 'GRADUATED' | 'WITHDRAWN';

export type ParentRelationship =
  | 'FATHER'
  | 'MOTHER'
  | 'LEGAL_GUARDIAN'
  | 'OTHER';

export type EnrollmentType = 'NEW' | 'RENEWAL';

export type EnrollmentStatus =
  | 'PENDING'
  | 'VALIDATED'
  | 'SUSPENDED'
  | 'CANCELLED';

export type FeeSource = 'FEE_STRUCTURE' | 'MANUAL';

export type FeeStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'CANCELLED';

export type ScholarshipStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';

export type PaymentMethod =
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'MOBILE_MONEY'
  | 'CHEQUE'
  | 'OTHER';

export type PaymentStatus = 'REGISTERED' | 'VALIDATED' | 'CANCELLED';

export type PaymentSource = 'MANUAL' | 'IMPORT' | 'API';

export type ScheduleStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED';

export type InstallmentStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export type NotificationKind =
  | 'PAYMENT_VALIDATED'
  | 'PAYMENT_REGISTERED'
  | 'PAYMENT_CANCELLED'
  | 'DUE_REMINDER'
  | 'OVERDUE'
  | 'BALANCE_ALERT'
  | 'SCHEDULE_APPROVED'
  | 'SCHEDULE_REJECTED'
  | 'SCHEDULE_PROPOSED'
  | 'ENROLLMENT_VALIDATED'
  | 'SCHOLARSHIP_APPROVED'
  | 'SCHOLARSHIP_REJECTED'
  | 'GENERAL';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'VALIDATE'
  | 'CANCEL'
  | 'LOGIN'
  | 'EXPORT'
  | 'IMPORT';

export type ImportKind = 'STUDENTS' | 'ENROLLMENTS' | 'PAYMENTS' | 'SYNC';

export type ImportStatus = 'PREVIEW' | 'COMMITTED' | 'FAILED';

export type CardPaymentStatus = 'NO_FEES' | 'SETTLED' | 'PARTIAL' | 'PENDING';

export type BreakdownDimension =
  | 'program'
  | 'level'
  | 'academic_year'
  | 'category'
  | 'status';

/* ======================================================================
 *  Académique (academics)
 * ==================================================================== */

/** Année académique (AcademicYearSerializer). */
export interface AcademicYear {
  id: string;
  name: string;
  start_date: IsoDate;
  end_date: IsoDate;
  is_current: boolean;
  is_active: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Niveau d'un programme (dans ProgramSerializer.levels). */
export interface ProgramLevelItem {
  id: string;
  code: string;
  name: string;
  rank: number;
  is_active: boolean;
}

/** Filière / programme (ProgramSerializer). */
export interface Program {
  id: string;
  code: string;
  name: string;
  description: string;
  is_active: boolean;
  levels: ProgramLevelItem[];
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Niveau (LevelSerializer). */
export interface Level {
  id: string;
  code: string;
  name: string;
  rank: number;
  description: string;
  is_active: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Association programme × niveau (ProgramLevelSerializer). */
export interface ProgramLevel {
  id: string;
  program: string;
  program_name: string;
  level: string;
  level_name: string;
  is_active: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/* ======================================================================
 *  Étudiants et parents (students)
 * ==================================================================== */

/** Lien étudiant ↔ parent (StudentParentSerializer). */
export interface StudentParentLink {
  id: string;
  student: string;
  parent: string;
  parent_name: string;
  student_name: string;
  relationship: ParentRelationship;
  is_primary: boolean;
  is_legal_guardian: boolean;
  receives_notifications: boolean;
  can_view_finances: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Enfant tel que listé dans ParentSerializer.children. */
export interface ParentChild {
  id: string;
  matricule: string;
  full_name: string;
  relationship: string;
  is_primary: boolean;
  can_view_finances: boolean;
  receives_notifications: boolean;
  link_id: string;
}

/** Parent (ParentSerializer). */
export interface Parent {
  id: string;
  user: string | null;
  /** Présent uniquement si le compte est lié. */
  account_email?: string;
  last_name: string;
  first_name: string;
  other_names: string;
  email: string;
  phone: string;
  secondary_phone: string;
  address: string;
  is_active: boolean;
  children: ParentChild[];
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Parent tel que listé dans StudentSerializer.parents. */
export interface StudentParentItem {
  id: string;
  full_name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
  can_view_finances: boolean;
  receives_notifications: boolean;
  link_id: string;
}

/** Étudiant (StudentSerializer). */
export interface Student {
  id: string;
  matricule: string;
  user: string | null;
  account_email?: string;
  last_name: string;
  first_name: string;
  other_names: string;
  date_of_birth: IsoDate;
  place_of_birth: string;
  gender: Gender;
  email: string;
  phone: string;
  address: string;
  photo: string | null;
  photo_url: string | null;
  status: StudentStatus;
  parents: StudentParentItem[];
  enrollment_count: number;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/* ======================================================================
 *  Inscriptions (enrollments)
 * ==================================================================== */

/** Résumé financier d'une inscription (selon le rôle). */
export interface EnrollmentFinancialSummary {
  enrollment_id: string;
  total_due: number;
  total_paid: number;
  remaining: number;
  payment_percent: number;
  fee_count: number;
}

/** Inscription (EnrollmentSerializer). */
export interface Enrollment {
  id: string;
  reference: string;
  student: string;
  student_matricule: string;
  student_name: string;
  academic_year: string;
  academic_year_name: string;
  program_level: string;
  program_name: string;
  level_name: string;
  enrollment_type: EnrollmentType;
  type_display: string;
  enrollment_date: IsoDate;
  status: EnrollmentStatus;
  status_display: string;
  validated_at: IsoDateTime | null;
  notes: string;
  fee_count: number;
  financial_summary: EnrollmentFinancialSummary | null;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/* ======================================================================
 *  Frais et bourses (finance)
 * ==================================================================== */

/** Catégorie de frais (FeeCategorySerializer). */
export interface FeeCategory {
  id: string;
  code: string;
  name: string;
  description: string;
  is_tuition: boolean;
  is_active: boolean;
  fee_structure_count: number;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Barème de frais (FeeStructureSerializer). */
export interface FeeStructure {
  id: string;
  category: string;
  category_name: string;
  academic_year: string;
  academic_year_name: string;
  program_level: string;
  program_name: string;
  level_name: string;
  amount: number;
  description: string;
  is_active: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Frais d'un étudiant (StudentFeeSerializer). */
export interface StudentFee {
  id: string;
  reference: string;
  enrollment: string;
  enrollment_reference: string;
  student_matricule: string;
  student_name: string;
  academic_year: string;
  category: string;
  category_name: string;
  is_tuition: boolean;
  fee_structure: string | null;
  source: FeeSource;
  label: string;
  initial_amount: number;
  discount_amount: number;
  net_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: FeeStatus;
  notes: string;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Tableau de bord financier (FinanceDashboardSerializer). */
export interface FinanceDashboard {
  total_due: number;
  total_paid: number;
  total_remaining: number;
  payment_percent: number;
  fees_by_status_amount: Partial<Record<FeeStatus, number>>;
  fees_by_status_count: Partial<Record<FeeStatus, number>>;
}

/** Bourse (ScholarshipSerializer) — percentage : 50 ou 70. */
export interface Scholarship {
  id: string;
  code: string;
  name: string;
  percentage: number;
  description: string;
  is_active: boolean;
  assignment_count: number;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Attribution de bourse (StudentScholarshipSerializer). */
export interface StudentScholarship {
  id: string;
  enrollment: string;
  enrollment_reference: string;
  student_matricule: string;
  student_name: string;
  scholarship: string;
  scholarship_name: string;
  percentage: number;
  status: ScholarshipStatus;
  approved_at: IsoDateTime | null;
  notes: string;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/* ======================================================================
 *  Paiements (payments)
 * ==================================================================== */

/** Imputation d'un paiement sur un frais (PaymentAllocationSerializer). */
export interface PaymentAllocation {
  id: string;
  student_fee: string;
  category: string;
  fee_label: string;
  schedule_installment: string | null;
  installment_number: number | null;
  amount: number;
  created_at: IsoDateTime;
}

/** Correction d'un paiement (PaymentCorrectionSerializer). */
export interface PaymentCorrection {
  id: string;
  payment: string;
  changes: Record<string, unknown>;
  reason: string;
  corrected_by: string;
  corrected_by_email: string;
  created_at: IsoDateTime;
}

/** Paiement (PaymentSerializer). */
export interface Payment {
  id: string;
  reference: string;
  enrollment: string;
  enrollment_reference: string;
  student_matricule: string;
  student_name: string;
  program_name: string;
  academic_year: string;
  student_fee: string;
  fee_reference: string;
  fee_label: string;
  schedule_installment: string | null;
  installment_number: number | null;
  amount: number;
  method: PaymentMethod;
  method_display: string;
  payment_date: IsoDate;
  official_receipt_reference: string;
  status: PaymentStatus;
  status_display: string;
  source: PaymentSource;
  created_by: string;
  created_by_email: string;
  validated_by: string | null;
  validated_by_email: string | null;
  validated_at: IsoDateTime | null;
  cancelled_by: string | null;
  cancelled_by_email: string | null;
  cancelled_at: IsoDateTime | null;
  cancellation_reason: string;
  notes: string;
  paid_on_fee: number;
  fee_remaining: number;
  can_validate: boolean;
  can_edit: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/* ======================================================================
 *  Échéanciers (schedules)
 * ==================================================================== */

/** Politique d'échéancier (SchedulePolicySerializer). */
export interface SchedulePolicy {
  id: string;
  academic_year: string;
  academic_year_name: string;
  first_installment_amount: number;
  balance_deadline: IsoDate;
  configured_by: string;
  configured_by_email: string;
  is_active: boolean;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Tranche d'échéancier (InstallmentSerializer). */
export interface Installment {
  id: string;
  installment_number: number;
  due_date: IsoDate;
  amount: number;
  status: InstallmentStatus;
  status_display: string;
  paid_amount: number;
  remaining_amount: number;
  is_overdue: boolean;
  notes: string;
  created_at: IsoDateTime;
}

/**
 * Ligne plate d'une tranche (FlatInstallmentSerializer) :
 * suivi comptable de toutes les tranches, une ligne par tranche.
 */
export interface FlatInstallment {
  id: string;
  schedule_reference: string;
  schedule_status: ScheduleStatus;
  student_name: string;
  matricule: string;
  enrollment_reference: string;
  installment_number: number;
  amount: number;
  paid_amount: number;
  remaining_amount: number;
  due_date: IsoDate;
  status: InstallmentStatus;
  status_display: string;
  is_overdue: boolean;
}

/** Échéancier (PaymentScheduleSerializer). */
export interface PaymentSchedule {
  id: string;
  reference: string;
  enrollment: string;
  enrollment_reference: string;
  student_matricule: string;
  student_name: string;
  academic_year: string;
  policy: string;
  requested_by: string;
  requested_by_email: string | null;
  reviewed_by: string | null;
  reviewed_by_email: string | null;
  reviewed_at: IsoDateTime | null;
  rejection_reason: string;
  total_amount: number;
  first_installment_amount: number;
  deadline: IsoDate;
  status: ScheduleStatus;
  status_display: string;
  balance_remaining: number;
  can_review: boolean;
  can_propose_again: boolean;
  installments: Installment[];
  notes: string;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** Tranche proposée par un parent (InstallmentInputSerializer). */
export interface InstallmentInput {
  installment_number: number;
  due_date: IsoDate;
  amount: number;
  notes?: string;
}

/* ======================================================================
 *  Cartes numériques (student_cards)
 * ==================================================================== */

/** Informations étudiant sur la carte. */
export interface CardStudent {
  matricule: string;
  full_name: string;
  photo_url: string | null;
  gender: string;
  date_of_birth: IsoDate;
}

/** Informations académiques sur la carte. */
export interface CardAcademic {
  program: string;
  program_code: string;
  level: string;
  level_code: string;
  academic_year: string;
  enrollment_reference: string;
  enrollment_date: IsoDate;
}

/** Situation financière sur la carte. */
export interface CardFinancials {
  total_due: number;
  total_paid: number;
  remaining: number;
  payment_percent: number;
  payment_status: CardPaymentStatus;
}

/** Validité de la carte. */
export interface CardValidity {
  issued_at: IsoDateTime;
  valid_until: IsoDate;
}

/** QR code de la carte. */
export interface CardQr {
  image: string;
  verify_url: string;
  token: string;
}

/** Carte numérique (StudentCardSerializer). */
export interface StudentCard {
  card_number: string;
  student: CardStudent;
  academic: CardAcademic;
  /** `null` si le parent n'a pas le droit de voir les finances. */
  financials: CardFinancials | null;
  validity: CardValidity;
  qr: CardQr;
}

/** Vérification de carte (CardVerifySerializer). */
export interface CardVerifyResult {
  valid: boolean;
  card_number: string;
  student: { matricule: string; full_name: string; gender: string };
  academic: { program: string; level: string; academic_year: string };
  payment_status: CardPaymentStatus;
  payment_percent: number;
  valid_until: IsoDate;
  checked_at: IsoDateTime;
  disclaimer: string;
}

/* ======================================================================
 *  Notifications (notifications)
 * ==================================================================== */

/** Notification (NotificationSerializer). */
export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  message: string;
  link: string;
  entity: string;
  entity_id: string;
  is_read: boolean;
  read_at: IsoDateTime | null;
  created_at: IsoDateTime;
  age_seconds: number;
}

/* ======================================================================
 *  Journal d'audit (audit)
 * ==================================================================== */

/** Entrée de journal (AuditLogSerializer). */
export interface AuditLog {
  id: string;
  actor: string | null;
  actor_email: string;
  action: AuditAction;
  entity: string;
  entity_id: string;
  summary: string;
  changes: Record<string, unknown>;
  ip_address: string | null;
  created_at: IsoDateTime;
}

/** Import de données (DataImportSerializer). */
export interface DataImport {
  id: string;
  kind: ImportKind;
  status: ImportStatus;
  filename: string;
  source: PaymentSource;
  total_rows: number;
  valid_rows: number;
  created_rows: number;
  updated_rows: number;
  skipped_rows: number;
  error_rows: number;
  report: Record<string, unknown>;
  performed_by: string | null;
  performed_by_email: string | null;
  created_at: IsoDateTime;
}

/* ======================================================================
 *  Import étudiants (students)
 * ==================================================================== */

/** Ligne d'aperçu d'import (ImportRowSerializer). */
export interface ImportRow {
  row: number;
  status: string;
  errors: string[];
  data?: Record<string, unknown>;
}

/** Rapport d'import (StudentImportReportSerializer). */
export interface StudentImportReport {
  filename: string;
  total: number;
  valid: number;
  duplicates: number;
  errors: number;
  rows: ImportRow[];
  created?: number;
  skipped?: number;
  links_created?: number;
}

/* ======================================================================
 *  Rapports (reports)
 * ==================================================================== */

/** Vue d'ensemble (OverviewReportSerializer). */
export interface OverviewReport {
  students_active: number;
  enrollments_validated: number;
  total_due: number;
  total_paid: number;
  total_remaining: number;
  payment_percent: number;
  payments_registered_pending: number;
  schedules_pending: number;
  installments_overdue: number;
  generated_at: IsoDateTime;
}

/** Recette d'un mois (CollectionMonthSerializer). */
export interface CollectionMonth {
  month: number;
  label: string;
  amount: number;
  count: number;
}

/** Recette d'un jour (mode plage `from`/`to`). */
export interface CollectionDay {
  date: IsoDate;
  label: string;
  amount: number;
  count: number;
}

/** Recette par mode de paiement (CollectionMethodSerializer). */
export interface CollectionMethod {
  amount: number;
  count: number;
  label: string;
}

/**
 * Rapport de recettes (CollectionsReportSerializer).
 * `granularity='month'` : tableau `months` ; `granularity='day'` :
 * tableau `days` sur la plage `from`/`to`.
 */
export interface CollectionsReport {
  granularity: 'month' | 'day';
  year?: number;
  from?: IsoDate;
  to?: IsoDate;
  months?: CollectionMonth[];
  days?: CollectionDay[];
  by_method: Record<string, CollectionMethod>;
  total: number;
}

/** Élément de répartition (BreakdownItemSerializer). */
export interface BreakdownItem {
  label: string;
  due: number;
  paid: number;
  remaining: number;
  count: number;
  /** Effectif étudiant de la dimension (filière, niveau…). */
  students: number;
  percent: number;
}

/** Rapport de répartition (BreakdownReportSerializer). */
export interface BreakdownReport {
  dimension: BreakdownDimension;
  results: BreakdownItem[];
}

/** Créance (OutstandingItemSerializer). */
export interface OutstandingItem {
  enrollment_id: string;
  reference: string;
  matricule: string;
  student_name: string;
  academic_year: string;
  due: number;
  paid: number;
  remaining: number;
}

/** Rapport de créances (OutstandingReportSerializer). */
export interface OutstandingReport {
  count: number;
  results: OutstandingItem[];
}

/* ======================================================================
 *  Supervision (accounts/stats, health)
 * ==================================================================== */

/** Statistiques de comptes (UserViewSet `stats`). */
export interface AccountsStats {
  users_total: number;
  by_role: Partial<Record<Role, number>>;
  active: number;
  inactive: number;
  recent: number;
  students: number;
  parents: number;
  staff: number;
  generated_at: IsoDateTime;
}

/** État d'un service technique (HealthView). */
export interface HealthService {
  key: string;
  label: string;
  status: 'operational' | 'error' | 'not_configured';
  detail: string;
  latency_ms?: number;
}

/** État des services de la plateforme (HealthView). */
export interface HealthReport {
  status: 'ok' | 'degraded';
  checked_at: IsoDateTime;
  services: HealthService[];
}

/* ======================================================================
 *  Réponses transverses
 * ==================================================================== */

/** Réponse d'un endpoint de détail sans corps (message serveur). */
export interface DetailResponse {
  detail: string;
}

import {
  Banknote,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  ClipboardList,
  GraduationCap,
  QrCode,
  ReceiptText,
  ScrollText,
  Upload,
  UserCog,
  UsersRound,
  LayoutDashboard,
  type LucideIcon,
} from 'lucide-react';

import type { Role } from '../api/types';

const ALL: Role[] = [
  'SUPERADMIN',
  'DIRECTEUR',
  'COMPTABLE',
  'SCOLARITE',
  'PARENT',
  'ETUDIANT',
];

/** Entrée de menu de navigation. */
export interface MenuItem {
  key: string;
  path: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  /** Libellé alternatif selon le rôle (ex. « Mes enfants » pour un parent). */
  labelByRole?: Partial<Record<Role, string>>;
}

/**
 * Structure de navigation : chaque entrée déclare les rôles qui
 * peuvent voir le lien. L'autorisation finale reste vérifiée par le
 * serveur à chaque requête.
 */
export const MENU_ITEMS: MenuItem[] = [
  {
    key: 'dashboard',
    path: '/',
    label: 'Tableau de bord',
    icon: LayoutDashboard,
    roles: ALL,
  },
  {
    key: 'students',
    path: '/etudiants',
    label: 'Étudiants',
    icon: GraduationCap,
    roles: ALL,
    labelByRole: {
      PARENT: 'Mes enfants',
      ETUDIANT: 'Mon dossier',
    },
  },
  {
    key: 'parents',
    path: '/parents',
    label: 'Parents',
    icon: UsersRound,
    roles: ['SUPERADMIN', 'SCOLARITE'],
  },
  {
    key: 'import',
    path: '/etudiants/import',
    label: 'Import étudiants',
    icon: Upload,
    roles: ['SUPERADMIN', 'SCOLARITE'],
  },
  {
    key: 'enrollments',
    path: '/inscriptions',
    label: 'Inscriptions',
    icon: ClipboardList,
    roles: ALL,
  },
  {
    key: 'fees',
    path: '/frais',
    label: 'Frais & bourses',
    icon: ReceiptText,
    roles: ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'PARENT', 'ETUDIANT'],
  },
  {
    key: 'payments',
    path: '/paiements',
    label: 'Paiements',
    icon: Banknote,
    roles: ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'PARENT', 'ETUDIANT'],
  },
  {
    key: 'schedules',
    path: '/echanciers',
    label: 'Échéanciers',
    icon: CalendarClock,
    roles: ALL,
  },
  {
    key: 'card',
    path: '/carte',
    label: 'Carte étudiante',
    icon: QrCode,
    roles: ALL,
  },
  {
    key: 'reports',
    path: '/rapports',
    label: 'Rapports',
    icon: BarChart3,
    roles: ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'],
  },
  {
    key: 'academics',
    path: '/academique',
    label: 'Académique',
    icon: Building2,
    roles: ['SUPERADMIN', 'DIRECTEUR', 'SCOLARITE'],
  },
  {
    key: 'users',
    path: '/utilisateurs',
    label: 'Utilisateurs',
    icon: UserCog,
    roles: ['SUPERADMIN'],
  },
  {
    key: 'audit',
    path: '/audit',
    label: "Journal d'audit",
    icon: ScrollText,
    roles: ['SUPERADMIN', 'DIRECTEUR'],
  },
  {
    key: 'notifications',
    path: '/notifications',
    label: 'Notifications',
    icon: Bell,
    roles: ALL,
  },
];

/** Menu visible par un rôle donné. */
export function menuForRole(role: Role): MenuItem[] {
  return MENU_ITEMS.filter((item) => item.roles.includes(role));
}

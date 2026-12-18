import { useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  UploadCloud,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';

import api, { type ApiError } from '../api/client';
import { message } from '../api/notify';
import type { StudentImportReport } from '../api/types';
import { cn } from '../lib/cn';
import PageHeader from '../components/PageHeader';
import KpiCard from '../components/dashboard/KpiCard';
import StatusTag from '../components/StatusTag';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../components/ui/Card';
import DataTable from '../components/ui/DataTable';
import { ConfirmDialog } from '../components/ui/Dialog';
import { Field, Select } from '../components/ui/Field';
import { EmptyState } from '../components/ui/States';

/**
 * En-têtes du modèle CSV (noms canoniques de
 * students/import_service.py FIELD_ALIASES).
 */
const TEMPLATE_HEADERS = [
  'matricule',
  'last_name',
  'first_name',
  'date_of_birth',
  'place_of_birth',
  'gender',
  'email',
  'phone',
  'address',
  'status',
  'parent_last_name',
  'parent_first_name',
  'parent_phone',
  'parent_email',
  'relationship',
  'is_primary',
  'can_view_finances',
];

const TEMPLATE_SAMPLE = [
  '',
  'DOE',
  'Jean',
  '2004-05-12',
  'Cotonou',
  'M',
  'jean.doe@example.bj',
  '+229 97 00 00 00',
  'Cotonou, Haie Vive',
  'actif',
  'DOE',
  'Marie',
  '+229 96 11 22 33',
  'marie.doe@example.bj',
  'mere',
  'true',
  'true',
];

const REPORT_PAGE_SIZE = 20;

/** Mode d'envoi au serveur : aperçu ou import définitif. */
type ImportMode = 'preview' | 'commit';

/** Génère et télécharge le modèle CSV (UTF-8 avec BOM, séparateur « ; »). */
function downloadTemplate() {
  const escape = (value: string) =>
    value.includes(';') || value.includes('"')
      ? `"${value.replace(/"/g, '""')}"`
      : value;
  const lines = [
    TEMPLATE_HEADERS.join(';'),
    TEMPLATE_SAMPLE.map(escape).join(';'),
  ];
  // BOM UTF-8 pour ouverture directe dans Excel.
  const blob = new Blob(['﻿' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'modele-import-etudiants.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Import CSV / Excel d'étudiants en deux temps :
 * aperçu validé ligne par ligne, puis import définitif.
 */
export default function ImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<ImportMode>('preview');
  const [report, setReport] = useState<StudentImportReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [reportPage, setReportPage] = useState(1);
  const [dragOver, setDragOver] = useState(false);

  const isCommit = Boolean(report && report.created !== undefined);
  const reportRows = report?.rows ?? [];
  const reportPageRows = reportRows.slice(
    (reportPage - 1) * REPORT_PAGE_SIZE,
    reportPage * REPORT_PAGE_SIZE,
  );

  function handleFile(selected: File | undefined) {
    if (!selected) return;
    const name = (selected.name || '').toLowerCase();
    if (!name.endsWith('.csv') && !name.endsWith('.xlsx')) {
      message.error('Format non pris en charge : utilisez .csv ou .xlsx.');
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      message.error('Le fichier dépasse la taille maximale (5 Mo).');
      return;
    }
    setFile(selected);
    setReport(null);
    setReportPage(1);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragOver(false);
    if (loading) return;
    handleFile(event.dataTransfer.files?.[0]);
  }

  async function runImport(selectedMode: ImportMode) {
    if (!file) {
      message.warning('Sélectionnez d’abord un fichier.');
      return;
    }
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('mode', selectedMode);
      const { data } = await api.post('/students/import/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setReport(data);
      setReportPage(1);
      if (selectedMode === 'commit') {
        message.success(
          `${data.created} étudiant(s) créé(s), ${data.skipped} ignoré(s).`,
        );
      } else {
        message.success('Aperçu généré : vérifiez les lignes avant import.');
      }
    } catch (error) {
      message.error((error as ApiError).apiDetail || "Échec de l'import.");
    } finally {
      setLoading(false);
      setCommitOpen(false);
    }
  }

  const rowColumns: LegacyColumnDef<
    StudentImportReport['rows'][number]
  >[] = [
    {
      accessorKey: 'row',
      header: 'Ligne',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue() as number}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'status',
      header: 'Statut',
      cell: ({ getValue }) => {
        const value = getValue() as string;
        if (value === 'valid') return <Badge tone="success">Valide</Badge>;
        if (value === 'duplicate') {
          return <Badge tone="warning">Doublon</Badge>;
        }
        return <StatusTag value="FAILED" />;
      },
    },
    {
      id: 'data',
      header: 'Données',
      enableSorting: false,
      cell: ({ row }) => {
        const d: Record<string, unknown> = row.original.data ?? {};
        const parts = [d.last_name, d.first_name, d.matricule].filter(Boolean);
        return parts.length ? parts.join(' · ') : '—';
      },
      meta: { hideOnMobile: true },
    },
    {
      id: 'errors',
      header: 'Erreurs',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.errors?.length ? (
          <ul className="m-0 list-inside list-disc p-0 text-xs text-danger-text">
            {row.original.errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Import d'étudiants"
        description="Import en masse par fichier CSV ou Excel : aperçu validé ligne par ligne, puis import définitif."
        actions={
          <Button variant="secondary" onClick={downloadTemplate}>
            <Download size={15} aria-hidden="true" />
            Modèle CSV
          </Button>
        }
      />

      <div className="mb-4 flex items-start gap-3 rounded-xl border border-ink-200 bg-tint-navy px-4 py-3 text-sm text-tint-navy-fg">
        <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          Colonnes obligatoires : last_name, first_name, date_of_birth, gender.
          Les colonnes manquantes sont signalées dans l'aperçu — rien n'est
          inséré avant la validation.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* --- Sélection du fichier ---------------------------------- */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Fichier source</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <label
              htmlFor="import-file"
              onDragOver={(event) => {
                event.preventDefault();
                if (!loading) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors',
                dragOver
                  ? 'border-brand-500 bg-brand-50'
                  : 'border-ink-200 bg-ink-50 hover:bg-ink-100',
                loading && 'cursor-not-allowed opacity-60',
              )}
            >
              <input
                id="import-file"
                type="file"
                accept=".csv,.xlsx"
                className="sr-only"
                disabled={loading}
                onChange={(event) => {
                  handleFile(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              <UploadCloud
                size={36}
                className="text-brand-600"
                aria-hidden="true"
              />
              <span className="mt-3 text-sm font-medium text-ink-900">
                Cliquez ou déposez un fichier CSV / Excel
              </span>
              <span className="mt-1 text-xs text-ink-500">
                5 Mo maximum · 5000 lignes maximum
              </span>
            </label>

            {file ? (
              <div className="flex items-center gap-2 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm">
                {file.name.toLowerCase().endsWith('.xlsx') ? (
                  <FileSpreadsheet
                    size={16}
                    className="text-success"
                    aria-hidden="true"
                  />
                ) : (
                  <FileText
                    size={16}
                    className="text-brand-600"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1 truncate text-ink-900">
                  {file.name}
                </span>
                <span className="shrink-0 text-xs text-ink-400">
                  {Math.max(1, Math.round(file.size / 1024))} Ko
                </span>
              </div>
            ) : null}

            <Field label="2. Mode" htmlFor="import-mode">
              <Select
                id="import-mode"
                value={mode}
                onChange={(event) =>
                  setMode(event.target.value as ImportMode)
                }
                disabled={loading}
              >
                <option value="preview">
                  Aperçu (validation sans insertion)
                </option>
                <option value="commit">Import définitif</option>
              </Select>
            </Field>

            <div>
              <Button
                className="w-full"
                loading={loading}
                disabled={!file}
                onClick={() => {
                  if (mode === 'commit') setCommitOpen(true);
                  else runImport('preview');
                }}
              >
                {mode === 'commit' ? "Lancer l'import" : "Générer l'aperçu"}
              </Button>

              {!report && !loading ? (
                <p className="mt-3 text-xs text-ink-400">
                  Aucun rapport pour l'instant. Commencez par un aperçu.
                </p>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* --- Rapport ------------------------------------------------ */}
        <div className="space-y-4 lg:col-span-2">
          {report ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <KpiCard
                  label="Lignes"
                  value={report.total}
                  icon={ClipboardList}
                  tone="default"
                />
                <KpiCard
                  label="Valides"
                  value={report.valid}
                  icon={CheckCircle2}
                  tone="success"
                />
                <KpiCard
                  label="Doublons"
                  value={report.duplicates}
                  icon={FileText}
                  tone="accent"
                />
                <KpiCard
                  label="Erreurs"
                  value={report.errors}
                  icon={AlertTriangle}
                  tone={report.errors > 0 ? 'danger' : 'default'}
                />
              </div>

              {isCommit ? (
                <div className="grid grid-cols-3 gap-3">
                  <KpiCard
                    label="Créés"
                    value={report.created}
                    icon={UserCheck}
                    tone="success"
                  />
                  <KpiCard
                    label="Ignorés"
                    value={report.skipped}
                    icon={UserX}
                    tone="default"
                  />
                  <KpiCard
                    label="Liens parents"
                    value={report.links_created}
                    icon={Users}
                    tone="default"
                  />
                </div>
              ) : null}

              <div>
                <h2 className="mb-2 text-sm font-semibold text-ink-950">
                  {isCommit
                    ? `Rapport d'import — ${report.filename}`
                    : `Aperçu — ${report.filename}`}
                </h2>
                <DataTable
                  columns={rowColumns}
                  data={reportPageRows}
                  total={reportRows.length}
                  page={reportPage}
                  pageSize={REPORT_PAGE_SIZE}
                  onPageChange={setReportPage}
                  emptyTitle="Aucune ligne dans le rapport"
                  emptyDescription="Le fichier ne contient aucune ligne exploitable."
                />
              </div>
            </>
          ) : (
            <Card className="border-dashed">
              <EmptyState
                title="Aucun rapport"
                description="Le rapport s'affichera ici après l'aperçu ou l'import."
              />
            </Card>
          )}
        </div>
      </div>

      {/* --- Confirmation d'import définitif -------------------------- */}
      <ConfirmDialog
        open={commitOpen}
        onOpenChange={setCommitOpen}
        title="Confirmer l'import définitif"
        message={`Les lignes valides du fichier ${file?.name || ''} seront insérées dans la base. Les doublons et lignes en erreur seront ignorés et listés dans le rapport. Cette action est journalisée dans le journal d'audit.`}
        confirmLabel="Importer"
        loading={loading}
        onConfirm={() => runImport('commit')}
      />
    </div>
  );
}

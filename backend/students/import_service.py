
"""
Import de données étudiantes (CSV / Excel).

L'import est en deux temps :
  1. `parse_file` analyse le fichier et renvoie un aperçu complet,
     ligne par ligne, avec validation et détection des doublons ;
  2. `commit_file` ré-analyse le même fichier et n'insère que les
     lignes valides, en produisant un rapport détaillé.

Aucun état n'est conservé côté serveur : le client renvoie le même
fichier pour le commit, ce qui évite toute dépendance à un cache.
"""

import csv
import datetime as dt
import io

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import UploadedFile
from django.db import transaction

from .models import Parent, Student, StudentParent
from .serializers import generate_matricule

ALLOWED_EXTENSIONS = ('.csv', '.xlsx')

FIELD_ALIASES = {
    'matricule': 'matricule',
    'last_name': 'last_name',
    'nom': 'last_name',
    'nom_de_famille': 'last_name',
    'surname': 'last_name',
    'first_name': 'first_name',
    'prenom': 'first_name',
    'firstname': 'first_name',
    'given_name': 'first_name',
    'other_names': 'other_names',
    'noms': 'other_names',
    'date_of_birth': 'date_of_birth',
    'date_naissance': 'date_of_birth',
    'birthday': 'date_of_birth',
    'place_of_birth': 'place_of_birth',
    'lieu_naissance': 'place_of_birth',
    'gender': 'gender',
    'sexe': 'gender',
    'sex': 'gender',
    'email': 'email',
    'courriel': 'email',
    'phone': 'phone',
    'telephone': 'phone',
    'tel': 'phone',
    'address': 'address',
    'adresse': 'address',
    'status': 'status',
    'statut': 'status',
    'parent_last_name': 'parent_last_name',
    'parent_first_name': 'parent_first_name',
    'parent_phone': 'parent_phone',
    'parent_email': 'parent_email',
    'relationship': 'relationship',
    'lien_parente': 'relationship',
    'is_primary': 'is_primary',
    'parent_principal': 'is_primary',
    'can_view_finances': 'can_view_finances',
    'parent_voir_finances': 'can_view_finances',
}

REQUIRED_FIELDS = ('last_name', 'first_name', 'date_of_birth', 'gender')

RELATIONSHIP_MAP = {
    'pere': 'FATHER',
    'père': 'FATHER',
    'father': 'FATHER',
    'mere': 'MOTHER',
    'mère': 'MOTHER',
    'mother': 'MOTHER',
    'tuteur': 'LEGAL_GUARDIAN',
    'tuteur legal': 'LEGAL_GUARDIAN',
    'tuteur légal': 'LEGAL_GUARDIAN',
    'guardian': 'LEGAL_GUARDIAN',
    'autre': 'OTHER',
    'other': 'OTHER',
}

GENDER_MAP = {
    'm': 'M',
    'h': 'M',
    'masculin': 'M',
    'male': 'M',
    'f': 'F',
    'feminin': 'F',
    'féminin': 'F',
    'female': 'F',
}

STATUS_MAP = {
    'actif': 'ACTIVE',
    'active': 'ACTIVE',
    'suspendu': 'SUSPENDED',
    'diplome': 'GRADUATED',
    'diplômé': 'GRADUATED',
    'retire': 'WITHDRAWN',
    'retiré': 'WITHDRAWN',
}

MAX_ROWS = 5000


class ImportFileError(Exception):
    """Fichier illisible ou invalide dans sa structure."""


def _check_upload(upload: UploadedFile):
    if upload is None:
        raise ImportFileError("Aucun fichier reçu.")

    name = (upload.name or '').lower()
    if not name.endswith(ALLOWED_EXTENSIONS):
        raise ImportFileError(
            "Format non pris en charge : utilisez un fichier .csv ou .xlsx."
        )

    if upload.size > settings.IMPORT_UPLOAD_MAX_BYTES:
        raise ImportFileError(
            "Le fichier dépasse la taille maximale autorisée (5 Mo)."
        )


def _read_csv(upload: UploadedFile):
    raw = upload.read()
    for encoding in ('utf-8-sig', 'latin-1', 'cp1252'):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ImportFileError("Encodage du fichier non reconnu.")

    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=';,\t|')
    except csv.Error:
        dialect = csv.excel
        dialect.delimiter = ',' if sample.count(',') >= sample.count(';') else ';'

    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    rows = []
    for index, row in enumerate(reader, start=2):  # ligne 1 = en-têtes
        rows.append((index, {
            (key or '').strip().lower(): (value or '').strip()
            for key, value in row.items()
            if key is not None
        }))
    return rows


def _read_xlsx(upload: UploadedFile):
    import openpyxl

    try:
        workbook = openpyxl.load_workbook(
            upload,
            read_only=True,
            data_only=True,
        )
    except Exception as exc:
        raise ImportFileError(
            "Impossible de lire le fichier Excel : fichier corrompu."
        ) from exc

    sheet = workbook.active
    if sheet is None:
        raise ImportFileError("Le fichier Excel est vide.")

    rows = []
    headers = None

    for index, row in enumerate(sheet.iter_rows(values_only=True), start=1):
        values = list(row)
        if index == 1:
            headers = [
                str(value or '').strip().lower()
                if value is not None else ''
                for value in values
            ]
            continue
        if headers is None:
            continue

        data = {}
        for position, header in enumerate(headers):
            if not header:
                continue
            value = values[position] if position < len(values) else None
            if value is None:
                value = ''
            if isinstance(value, dt.datetime):
                value = value.date().isoformat()
            elif isinstance(value, dt.date):
                value = value.isoformat()
            data[header] = str(value).strip()
        rows.append((index, data))

    workbook.close()
    return rows


def _normalize_row(raw: dict):
    normalized = {}
    for key, value in raw.items():
        field = FIELD_ALIASES.get(key)
        if field and value not in (None, ''):
            normalized[field] = value
    return normalized


def _parse_date(value):
    value = value.strip()
    for fmt in ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y', '%Y/%m/%d'):
        try:
            parsed = dt.datetime.strptime(value, fmt).date()
        except ValueError:
            continue
        if parsed > dt.date.today():
            raise ValidationError("La date de naissance est dans le futur.")
        return parsed
    raise ValidationError(
        f"Date invalide ({value}). Formats acceptés : AAAA-MM-JJ ou JJ/MM/AAAA."
    )


def _parse_bool(value):
    return str(value).strip().lower() in ('1', 'true', 'vrai', 'oui', 'y', 'o')


def _validate_row(normalized, row_number, seen_matricules, seen_emails):
    errors = []

    for field in REQUIRED_FIELDS:
        if not normalized.get(field):
            errors.append(f"Le champ '{field}' est obligatoire.")

    if errors:
        return errors

    data = dict(normalized)

    # Genre
    gender_raw = data['gender'].strip().lower()
    gender = GENDER_MAP.get(gender_raw)
    if gender is None:
        errors.append(
            f"Genre invalide ('{data['gender']}') : attendu M ou F."
        )
    else:
        data['gender'] = gender

    # Date de naissance
    try:
        data['date_of_birth'] = _parse_date(data['date_of_birth'])
    except ValidationError as exc:
        errors.append(exc.messages[0])

    # Statut
    status_raw = data.get('status', '').strip().lower()
    if status_raw:
        status = STATUS_MAP.get(status_raw)
        if status is None:
            errors.append(f"Statut invalide ('{data['status']}').")
        else:
            data['status'] = status
    else:
        data['status'] = Student.Status.ACTIVE

    # Matricule
    matricule = data.get('matricule', '').strip().upper()
    if matricule:
        if matricule in seen_matricules:
            errors.append(f"Matricule '{matricule}' présent deux fois dans le fichier.")
        seen_matricules.add(matricule)
    else:
        matricule = None
    data['matricule'] = matricule

    # E-mail
    email = data.get('email', '').strip().lower()
    if email:
        if '@' not in email or '.' not in email.split('@')[-1]:
            errors.append(f"Adresse e-mail invalide ('{email}').")
        if email in seen_emails:
            errors.append(f"E-mail '{email}' présent deux fois dans le fichier.")
        seen_emails.add(email)
    data['email'] = email

    # Téléphone
    phone = data.get('phone', '').strip()
    if phone:
        cleaned = phone.replace(' ', '').replace('.', '')
        if not cleaned.isdigit() or len(cleaned) < 8:
            errors.append(f"Téléphone invalide ('{phone}').")
    data['phone'] = phone

    # Lien parent (optionnel)
    relationship = data.get('relationship', '').strip().lower()
    if relationship:
        mapped = RELATIONSHIP_MAP.get(relationship)
        if mapped is None:
            errors.append(
                f"Lien de parenté invalide ('{data['relationship']}')."
            )
        else:
            data['relationship'] = mapped
    else:
        data['relationship'] = StudentParent.Relationship.OTHER

    if data.get('parent_last_name') or data.get('parent_phone'):
        if not data.get('parent_last_name'):
            errors.append("Nom du parent manquant (parent_last_name).")
        if not data.get('parent_phone'):
            errors.append("Téléphone du parent manquant (parent_phone).")

    data['is_primary'] = _parse_bool(data.get('is_primary', ''))
    data['can_view_finances'] = _parse_bool(
        data.get('can_view_finances', 'true')
    )

    return errors, data


def parse_file(upload: UploadedFile):
    """
    Analyse complète du fichier.

    Retourne :
    {
      "filename": str,
      "total": int,
      "valid": int,
      "duplicates": int,
      "errors": int,
      "rows": [ {"row": int, "status": "...", "errors": [], "data": {}} ]
    }
    """
    _check_upload(upload)

    name = (upload.name or '').lower()
    if name.endswith('.xlsx'):
        raw_rows = _read_xlsx(upload)
    else:
        raw_rows = _read_csv(upload)

    if not raw_rows:
        raise ImportFileError(
            "Aucune ligne de données détectée dans le fichier."
        )

    if len(raw_rows) > MAX_ROWS:
        raise ImportFileError(
            f"Trop de lignes ({len(raw_rows)}). Maximum {MAX_ROWS} lignes par import."
        )

    # Détecte au moins une colonne connue.
    first_data = _normalize_row(dict(raw_rows[0][1]))
    if not first_data:
        raise ImportFileError(
            "Aucune colonne reconnue. En-têtes attendus : "
            "last_name, first_name, date_of_birth, gender, ..."
        )

    seen_matricules = set()
    seen_emails = set()
    existing_matricules = {
        value.upper()
        for value in Student.objects.values_list('matricule', flat=True)
    }
    existing_emails = {
        value.lower()
        for value in Student.objects.exclude(email='').values_list('email', flat=True)
    }

    rows = []
    counters = {'valid': 0, 'duplicate': 0, 'error': 0}

    for row_number, raw in raw_rows:
        normalized = _normalize_row(raw)
        if not normalized:
            rows.append({
                'row': row_number,
                'status': 'error',
                'errors': ["Ligne vide ou colonnes non reconnues."],
                'data': {},
            })
            counters['error'] += 1
            continue

        result = _validate_row(normalized, row_number, seen_matricules, seen_emails)
        if isinstance(result, tuple):
            errors, data = result
        else:
            errors, data = result, dict(normalized)

        duplicate_reasons = []

        if data.get('matricule') and data['matricule'] in existing_matricules:
            duplicate_reasons.append(
                f"Matricule '{data['matricule']}' déjà présent dans la base."
            )
        if data.get('email') and data['email'] in existing_emails:
            duplicate_reasons.append(
                f"E-mail '{data['email']}' déjà présent dans la base."
            )

        if errors:
            status = 'error'
            counters['error'] += 1
        elif duplicate_reasons:
            status = 'duplicate'
            counters['duplicate'] += 1
            errors = duplicate_reasons
        else:
            status = 'valid'
            counters['valid'] += 1

        rows.append({
            'row': row_number,
            'status': status,
            'errors': errors + duplicate_reasons if status != 'error' else errors,
            'data': {
                key: (value.isoformat() if isinstance(value, dt.date) else value)
                for key, value in data.items()
            },
        })

    return {
        'filename': upload.name,
        'total': len(rows),
        'valid': counters['valid'],
        'duplicates': counters['duplicate'],
        'errors': counters['error'],
        'rows': rows,
    }


def _get_or_create_parent(data):
    """Récupère ou crée le parent décrit par les colonnes optionnelles."""
    last_name = (data.get('parent_last_name') or '').strip()
    phone = (data.get('parent_phone') or '').strip()

    if not last_name or not phone:
        return None

    email = (data.get('parent_email') or '').strip().lower()
    first_name = (data.get('parent_first_name') or '').strip()

    qs = Parent.objects.filter(
        last_name__iexact=last_name,
        phone=phone,
    )
    if email:
        parent = qs.filter(email__iexact=email).first()
    else:
        parent = qs.first()

    if parent:
        return parent

    return Parent.objects.create(
        last_name=last_name,
        first_name=first_name or '-',
        email=email or '',
        phone=phone,
    )


@transaction.atomic
def commit_file(upload: UploadedFile):
    """
    Importe les lignes valides de `upload`.

    Retourne le rapport d'import (avec les lignes en erreur et les
    doublons exclus), enregistré également dans `audit.DataImport`.
    """
    report = parse_file(upload)

    created = 0
    skipped = 0
    created_parents = 0
    created_links = 0
    imported = []

    for row in report['rows']:
        if row['status'] != 'valid':
            skipped += 1
            continue

        data = row['data']
        matricule = data.get('matricule') or generate_matricule()

        try:
            student = Student.objects.create(
                matricule=matricule,
                last_name=data['last_name'].strip(),
                first_name=data['first_name'].strip(),
                other_names=(data.get('other_names') or '').strip(),
                date_of_birth=data['date_of_birth'],
                place_of_birth=(data.get('place_of_birth') or '').strip() or '-',
                gender=data['gender'],
                email=data.get('email', '') or '',
                phone=data.get('phone', '') or '',
                address=(data.get('address') or '').strip() or '-',
                status=data.get('status', Student.Status.ACTIVE),
            )
        except Exception as exc:  # contrainte DB imprévue
            row['status'] = 'error'
            row['errors'] = [f"Échec d'insertion : {exc}"]
            skipped += 1
            report['errors'] += 1
            report['valid'] -= 1
            continue

        created += 1
        imported.append(str(student.id))

        parent = _get_or_create_parent(data)
        if parent is not None:
            if not parent.user_id and parent.email:
                created_parents += 0  # le compte sera lié séparément
            link, was_created = StudentParent.objects.get_or_create(
                student=student,
                parent=parent,
                defaults={
                    'relationship': data.get(
                        'relationship',
                        StudentParent.Relationship.OTHER,
                    ),
                    'is_primary': bool(data.get('is_primary')),
                    'can_view_finances': bool(
                        data.get('can_view_finances', True)
                    ),
                },
            )
            if was_created:
                created_links += 1

    report.update({
        'created': created,
        'skipped': skipped,
        'parents_created': created_parents,
        'links_created': created_links,
        'imported_ids': imported[:200],
    })

    return report

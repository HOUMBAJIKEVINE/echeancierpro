
from datetime import datetime, timedelta

from django.db.models import Count, Q, Sum
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import response, status
from rest_framework.response import Response
from rest_framework.views import APIView

from enrollments.models import Enrollment
from finance.models import StudentFee
from payments.models import Payment
from schedules.models import PaymentSchedule, ScheduleInstallment
from students.models import Student

from .serializers import (
    BreakdownReportSerializer,
    CollectionsReportSerializer,
    OutstandingReportSerializer,
    OverviewReportSerializer,
)

FINANCE_ROLES = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE')

YEAR_PARAMETER = OpenApiParameter(
    'year',
    type=OpenApiTypes.UUID,
    required=False,
    description="UUID de l'année académique (par défaut : année courante).",
)


class BaseReportView(APIView):
    def check_access(self, request):
        if request.user.role not in FINANCE_ROLES:
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Accès réservé au personnel financier.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )
        return None

    def _year_id(self, request):
        return request.query_params.get('year')


class OverviewReportView(BaseReportView):
    """Indicateurs clés pour le tableau de bord du directeur."""

    @extend_schema(
        responses=OverviewReportSerializer,
        parameters=[YEAR_PARAMETER],
    )
    def get(self, request):
        denied = self.check_access(request)
        if denied:
            return denied

        year_id = self._year_id(request)
        enrollments = Enrollment.objects.filter(
            status=Enrollment.Status.VALIDATED,
        )
        if year_id:
            enrollments = enrollments.filter(academic_year_id=year_id)

        fees = StudentFee.objects.exclude(status=StudentFee.Status.CANCELLED)
        if year_id:
            fees = fees.filter(enrollment__academic_year_id=year_id)

        total_due = fees.aggregate(total=Sum('net_amount'))['total'] or 0

        paid_qs = Payment.objects.filter(status=Payment.Status.VALIDATED)
        if year_id:
            paid_qs = paid_qs.filter(enrollment__academic_year_id=year_id)
        total_paid = paid_qs.aggregate(total=Sum('amount'))['total'] or 0

        today = timezone.localdate()
        current_year_id = year_id
        if not current_year_id:
            current = Enrollment.objects.filter(
                academic_year__is_current=True,
            ).values_list('academic_year_id', flat=True).first()
            current_year_id = current

        students_qs = Student.objects.filter(status=Student.Status.ACTIVE)
        if current_year_id:
            active_students = enrollments.values('student_id').distinct().count()
        else:
            active_students = students_qs.count()

        pending_schedules = PaymentSchedule.objects.filter(
            status=PaymentSchedule.Status.PENDING,
        ).count()

        overdue_installments = ScheduleInstallment.objects.filter(
            payment_schedule__status=PaymentSchedule.Status.APPROVED,
            due_date__lt=today,
            status__in=[
                ScheduleInstallment.Status.PENDING,
                ScheduleInstallment.Status.PARTIAL,
                ScheduleInstallment.Status.OVERDUE,
            ],
        ).count()

        registered_payments = Payment.objects.filter(
            status=Payment.Status.REGISTERED,
        ).count()

        return Response({
            'students_active': active_students,
            'enrollments_validated': enrollments.count(),
            'total_due': total_due,
            'total_paid': total_paid,
            'total_remaining': max(0, total_due - total_paid),
            'payment_percent': (
                round(min(100.0, total_paid / total_due * 100), 1)
                if total_due else 0.0
            ),
            'payments_registered_pending': registered_payments,
            'schedules_pending': pending_schedules,
            'installments_overdue': overdue_installments,
            'generated_at': timezone.now().isoformat(),
        })


class CollectionsReportView(BaseReportView):
    """
    Encaissements validés.

    Deux granularités :
    - `?year=2026` : par mois sur l'année civile (12 lignes) ;
    - `?from=2026-12-01&to=2026-12-11` : par jour sur la plage
      (une ligne par jour, y compris les jours sans encaissement).
    """

    MAX_RANGE_DAYS = 366

    @extend_schema(
        responses=CollectionsReportSerializer,
        parameters=[
            OpenApiParameter(
                'year',
                type=OpenApiTypes.INT,
                required=False,
                description="Année civile (par défaut : année courante).",
            ),
            OpenApiParameter(
                'from',
                type=OpenApiTypes.DATE,
                required=False,
                description="Début de plage (YYYY-MM-DD) : mode jour.",
            ),
            OpenApiParameter(
                'to',
                type=OpenApiTypes.DATE,
                required=False,
                description="Fin de plage (YYYY-MM-DD) : mode jour.",
            ),
        ],
    )
    def get(self, request):
        denied = self.check_access(request)
        if denied:
            return denied

        date_from = request.query_params.get('from')
        date_to = request.query_params.get('to')
        if date_from or date_to:
            return self._by_day(request, date_from, date_to)
        return self._by_month(request)

    def _by_month(self, request):
        """Encaissements agrégés par mois sur une année civile."""
        try:
            year = int(
                request.query_params.get('year', timezone.now().year)
            )
        except ValueError:
            return Response(
                {'error': {
                    'code': 'invalid_year',
                    'detail': "L'année doit être un entier.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        rows = (
            Payment.objects.filter(
                status=Payment.Status.VALIDATED,
                payment_date__year=year,
            )
            .values('payment_date__month')
            .annotate(total=Sum('amount'), count=Count('id'))
            .order_by('payment_date__month')
        )

        by_month = {row['payment_date__month']: row for row in rows}

        months = [
            {
                'month': month,
                'label': datetime(year, month, 1).strftime('%b'),
                'amount': by_month.get(month, {}).get('total', 0),
                'count': by_month.get(month, {}).get('count', 0),
            }
            for month in range(1, 13)
        ]

        by_method = self._by_method(
            payment_date__year=year,
        )

        return Response({
            'granularity': 'month',
            'year': year,
            'months': months,
            'by_method': by_method,
            'total': sum(item['amount'] for item in months),
        })

    def _by_day(self, request, date_from, date_to):
        """Encaissements par jour sur une plage (filtre de période)."""
        parsed = self._parse_range(date_from, date_to)
        if isinstance(parsed, Response):
            return parsed
        start, end = parsed

        rows = (
            Payment.objects.filter(
                status=Payment.Status.VALIDATED,
                payment_date__gte=start,
                payment_date__lte=end,
            )
            .values('payment_date')
            .annotate(total=Sum('amount'), count=Count('id'))
            .order_by('payment_date')
        )
        by_day = {row['payment_date']: row for row in rows}

        days = []
        current = start
        while current <= end:
            row = by_day.get(current, {})
            days.append({
                'date': current.isoformat(),
                'label': current.strftime('%d/%m'),
                'amount': row.get('total', 0),
                'count': row.get('count', 0),
            })
            current += timedelta(days=1)

        return Response({
            'granularity': 'day',
            'from': start.isoformat(),
            'to': end.isoformat(),
            'days': days,
            'by_method': self._by_method(
                payment_date__gte=start,
                payment_date__lte=end,
            ),
            'total': sum(item['amount'] for item in days),
        })

    def _parse_range(self, date_from, date_to):
        """Valide la plage `from`/`to` (retourne un 400 si invalide)."""
        try:
            start = (
                datetime.strptime(date_from, '%Y-%m-%d').date()
                if date_from else None
            )
            end = (
                datetime.strptime(date_to, '%Y-%m-%d').date()
                if date_to else None
            )
        except ValueError:
            return Response(
                {'error': {
                    'code': 'invalid_date',
                    'detail': "Format de date attendu : YYYY-MM-DD.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if start is None or end is None:
            return Response(
                {'error': {
                    'code': 'missing_bound',
                    'detail': (
                        "Les paramètres 'from' et 'to' sont requis "
                        "ensemble."
                    ),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if start > end:
            return Response(
                {'error': {
                    'code': 'invalid_range',
                    'detail': "'from' doit précéder 'to'.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if (end - start).days > self.MAX_RANGE_DAYS:
            return Response(
                {'error': {
                    'code': 'range_too_large',
                    'detail': (
                        f"Plage trop longue : {self.MAX_RANGE_DAYS} "
                        "jours maximum."
                    ),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return start, end

    def _by_method(self, **date_filters):
        """Répartition des encaissements par mode de règlement."""
        return {
            row['method']: {
                'amount': row['total'],
                'count': row['count'],
                'label': Payment.Method(row['method']).label,
            }
            for row in Payment.objects.filter(
                status=Payment.Status.VALIDATED,
                **date_filters,
            ).values('method').annotate(
                total=Sum('amount'),
                count=Count('id'),
            )
        }


class BreakdownReportView(BaseReportView):
    """
    Répartition des dus / payés / restants.

    `?dimension=program|level|academic_year|category&year=<id>`
    """

    @extend_schema(
        responses=BreakdownReportSerializer,
        parameters=[
            OpenApiParameter(
                'dimension',
                type=OpenApiTypes.STR,
                required=False,
                enum=['program', 'level', 'academic_year', 'category',
                      'status'],
                description="Dimension de regroupement.",
            ),
            YEAR_PARAMETER,
        ],
    )
    def get(self, request):
        denied = self.check_access(request)
        if denied:
            return denied

        dimension = request.query_params.get('dimension', 'program')
        year_id = self._year_id(request)

        mapping = {
            'program': 'enrollment__program_level__program__name',
            'level': 'enrollment__program_level__level__name',
            'academic_year': 'enrollment__academic_year__name',
            'category': 'category__name',
            'status': 'status',
        }

        if dimension not in mapping:
            return Response(
                {'error': {
                    'code': 'invalid_dimension',
                    'detail': (
                        "Dimension invalide. Choisissez parmi : "
                        + ', '.join(mapping)
                    ),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        group_field = mapping[dimension]

        due_qs = StudentFee.objects.exclude(
            status=StudentFee.Status.CANCELLED,
        )
        paid_qs = Payment.objects.filter(status=Payment.Status.VALIDATED)

        if year_id:
            due_qs = due_qs.filter(enrollment__academic_year_id=year_id)
            paid_qs = paid_qs.filter(enrollment__academic_year_id=year_id)

        due_rows = due_qs.values(group_field).annotate(
            total=Sum('net_amount'),
            count=Count('id'),
            students=Count('enrollment__student', distinct=True),
        )

        paid_rows = paid_qs.values(
            'student_fee__' + group_field,
        ).annotate(total=Sum('amount'))

        paid_map = {
            row['student_fee__' + group_field]: row['total'] or 0
            for row in paid_rows
        }

        results = []
        for row in due_rows:
            label = row[group_field] or 'Non renseigné'
            paid = paid_map.get(row[group_field], 0)
            due = row['total'] or 0
            results.append({
                'label': label,
                'due': due,
                'paid': paid,
                'remaining': max(0, due - paid),
                'count': row['count'],
                'students': row['students'],
                'percent': (
                    round(min(100.0, paid / due * 100), 1) if due else 0.0
                ),
            })

        results.sort(key=lambda item: item['due'], reverse=True)

        return Response({
            'dimension': dimension,
            'results': results,
        })


class OutstandingReportView(BaseReportView):
    """
    Inscriptions présentant le plus fort solde restant
    (priorité de relance pour le comptable).
    """

    @extend_schema(
        responses=OutstandingReportSerializer,
        parameters=[YEAR_PARAMETER],
    )
    def get(self, request):
        denied = self.check_access(request)
        if denied:
            return denied

        year_id = self._year_id(request)

        fees = StudentFee.objects.exclude(status=StudentFee.Status.CANCELLED)
        if year_id:
            fees = fees.filter(enrollment__academic_year_id=year_id)

        # Montants dus agrégés par inscription en une requête, puis
        # inscriptions chargées en bloc (plus de boucle frais par frais).
        due_map = {
            row['enrollment_id']: row['total'] or 0
            for row in fees.values('enrollment_id').annotate(
                total=Sum('net_amount'),
            )
        }

        paid_map = {
            row['student_fee__enrollment_id']: row['total'] or 0
            for row in Payment.objects.filter(
                status=Payment.Status.VALIDATED,
            ).values('student_fee__enrollment_id').annotate(
                total=Sum('amount'),
            )
        }

        enrollment_ids = [
            enrollment_id
            for enrollment_id, due in due_map.items()
            if max(0, due - paid_map.get(enrollment_id, 0)) > 0
        ]
        enrollments = Enrollment.objects.filter(
            id__in=enrollment_ids,
        ).select_related('student', 'academic_year')

        results = []
        for enrollment in enrollments:
            due = due_map[enrollment.id]
            paid = paid_map.get(enrollment.id, 0)
            remaining = max(0, due - paid)
            if remaining <= 0:
                continue
            results.append({
                'enrollment_id': str(enrollment.id),
                'reference': enrollment.reference,
                'matricule': enrollment.student.matricule,
                'student_name': enrollment.student.full_name,
                'academic_year': enrollment.academic_year.name,
                'due': due,
                'paid': paid,
                'remaining': remaining,
            })

        results.sort(key=lambda item: item['remaining'], reverse=True)

        return Response({
            'count': len(results),
            'results': results[:25],
        })

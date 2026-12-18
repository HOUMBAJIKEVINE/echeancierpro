
from django.db.models import Count, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import HasRole
from audit.services import log_action
from notifications.services import notify, notify_parents_of

from .models import (
    FeeCategory,
    FeeStructure,
    Scholarship,
    StudentFee,
    StudentScholarship,
)
from .serializers import (
    FeeCategorySerializer,
    FeeStructureSerializer,
    FinanceDashboardSerializer,
    ScholarshipSerializer,
    StudentFeeSerializer,
    StudentScholarshipSerializer,
)
from .services import (
    apply_scholarship,
    cancel_student_fee,
    remove_scholarship,
)

from django.core.exceptions import ValidationError as DjangoValidationError

MANAGE_FEE_ROLES = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE')
SCHOLARSHIP_ROLES = ('SUPERADMIN', 'DIRECTEUR')
DECISION_ROLES = ('SUPERADMIN', 'DIRECTEUR')


class FeeCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = FeeCategorySerializer
    search_fields = ['code', 'name']
    filterset_fields = ['is_active', 'is_tuition']
    ordering_fields = ['name', 'code']
    ordering = ['name']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = FeeCategory.objects.all()

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*MANAGE_FEE_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def get_queryset(self):
        return FeeCategory.objects.annotate(
            fee_structure_count=Count('fee_structures'),
        )


class FeeStructureViewSet(viewsets.ModelViewSet):
    serializer_class = FeeStructureSerializer
    search_fields = ['category__name', 'academic_year__name']
    filterset_fields = [
        'category',
        'academic_year',
        'program_level',
        'is_active',
    ]
    ordering_fields = ['amount', 'created_at']
    ordering = ['academic_year__start_date', 'amount']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = FeeStructure.objects.select_related(
        'category', 'academic_year', 'program_level__program', 'program_level__level',
    )

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*MANAGE_FEE_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]


class StudentFeeViewSet(viewsets.ModelViewSet):
    """
    Frais affectés aux inscriptions.

    Lecture : personnel financier, plus les parents/étudiants
    pour leurs propres frais.
    """

    serializer_class = StudentFeeSerializer
    search_fields = [
        'reference',
        'label',
        'enrollment__student__matricule',
        'enrollment__student__last_name',
    ]
    filterset_fields = ['status', 'category', 'enrollment', 'source']
    ordering_fields = ['created_at', 'net_amount', 'status']
    ordering = ['-created_at']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'cancel'):
            return [HasRole(*MANAGE_FEE_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return StudentFee.objects.none()
        user = self.request.user
        from payments.models import Payment, PaymentAllocation

        # Montant validé déjà affecté à chaque frais, calculé en une
        # seule requête (sous-requête corrélée) au lieu d'un aggregate
        # par ligne lors de la sérialisation (élimine le N+1).
        paid_total = (
            PaymentAllocation.objects.filter(
                student_fee=OuterRef('pk'),
                payment__status=Payment.Status.VALIDATED,
            )
            .values('student_fee')
            .annotate(total=Sum('amount'))
            .values('total')
        )
        qs = StudentFee.objects.select_related(
            'category',
            'enrollment__student',
            'enrollment__academic_year',
            'fee_structure',
        ).annotate(
            paid_total=Coalesce(Subquery(paid_total), Value(0)),
        )

        if user.role in ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'):
            return qs
        if user.role == 'ETUDIANT':
            return qs.filter(enrollment__student__user=user)
        if user.role == 'PARENT':
            return qs.filter(
                enrollment__student__parent_links__parent__user=user,
                enrollment__student__parent_links__can_view_finances=True,
            ).distinct()
        return qs.none()

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        fee = self.get_object()
        reason = (request.data.get('reason') or '').strip()

        if not reason:
            return Response(
                {'error': {
                    'code': 'reason_required',
                    'detail': "Le motif d'annulation est obligatoire.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            cancel_student_fee(fee, reason)
        except DjangoValidationError as exc:
            return Response(
                {'error': {
                    'code': 'fee_locked',
                    'detail': exc.messages[0],
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        log_action(
            request=request,
            action='CANCEL',
            entity='StudentFee',
            entity_id=fee.id,
            summary=f"Annulation du frais {fee.reference}",
        )

        return Response(StudentFeeSerializer(fee, context={'request': request}).data)


class ScholarshipViewSet(viewsets.ModelViewSet):
    serializer_class = ScholarshipSerializer
    search_fields = ['code', 'name']
    filterset_fields = ['is_active', 'percentage']
    ordering_fields = ['name', 'percentage']
    ordering = ['name']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = Scholarship.objects.annotate(
        assignment_count=Count('student_assignments'),
    )

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*SCHOLARSHIP_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]


class StudentScholarshipViewSet(viewsets.ModelViewSet):
    """Attribution et décision sur les bourses."""

    serializer_class = StudentScholarshipSerializer
    search_fields = [
        'enrollment__student__matricule',
        'enrollment__student__last_name',
        'scholarship__name',
    ]
    filterset_fields = ['status', 'scholarship', 'enrollment']
    ordering_fields = ['created_at', 'approved_at']
    ordering = ['-created_at']
    http_method_names = ['get', 'post', 'head']

    def get_permissions(self):
        if self.action == 'create':
            return [HasRole(*SCHOLARSHIP_ROLES)]
        if self.action in ('approve', 'reject', 'revoke'):
            return [HasRole(*DECISION_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return StudentScholarship.objects.none()

        user = self.request.user
        qs = StudentScholarship.objects.select_related(
            'scholarship',
            'enrollment__student',
        )

        if user.role in ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'SCOLARITE'):
            return qs
        if user.role == 'ETUDIANT':
            return qs.filter(enrollment__student__user=user)
        if user.role == 'PARENT':
            # Même périmètre que les frais et paiements : uniquement les
            # enfants du parent, et seulement si le lien autorise la
            # consultation des finances.
            return qs.filter(
                enrollment__student__parent_links__parent__user=user,
                enrollment__student__parent_links__can_view_finances=True,
            ).distinct()
        return qs.none()

    def _decision(self, request, new_status, apply_action=None):
        scholarship = self.get_object()
        reason = (request.data.get('reason') or '').strip()

        if new_status == StudentScholarship.Status.APPROVED:
            if scholarship.status != StudentScholarship.Status.PENDING:
                return Response(
                    {'error': {
                        'code': 'invalid_state',
                        'detail': "Seule une bourse en attente peut être approuvée.",
                    }},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif new_status == StudentScholarship.Status.REJECTED:
            if scholarship.status != StudentScholarship.Status.PENDING:
                return Response(
                    {'error': {
                        'code': 'invalid_state',
                        'detail': "Seule une bourse en attente peut être refusée.",
                    }},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not reason:
                return Response(
                    {'error': {
                        'code': 'reason_required',
                        'detail': "Le motif du refus est obligatoire.",
                    }},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif new_status == StudentScholarship.Status.REVOKED:
            if scholarship.status != StudentScholarship.Status.APPROVED:
                return Response(
                    {'error': {
                        'code': 'invalid_state',
                        'detail': "Seule une bourse approuvée peut être retirée.",
                    }},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not reason:
                return Response(
                    {'error': {
                        'code': 'reason_required',
                        'detail': "Le motif du retrait est obligatoire.",
                    }},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            if new_status == StudentScholarship.Status.APPROVED:
                scholarship.status = StudentScholarship.Status.APPROVED
                scholarship.approved_at = timezone.now()
                scholarship.notes = reason or scholarship.notes
                scholarship.save(
                    update_fields=['status', 'approved_at', 'notes', 'updated_at'],
                )
                apply_scholarship(scholarship)
            else:
                if new_status == StudentScholarship.Status.REJECTED:
                    scholarship.notes = reason
                    scholarship.save(
                        update_fields=['notes', 'updated_at'],
                    )
                    scholarship.status = new_status
                    scholarship.save(update_fields=['status', 'updated_at'])
                else:
                    remove_scholarship(scholarship.enrollment)
                    scholarship.status = new_status
                    scholarship.notes = reason
                    scholarship.save(
                        update_fields=['status', 'notes', 'updated_at'],
                    )
        except DjangoValidationError as exc:
            return Response(
                {'error': {
                    'code': 'scholarship_rejected',
                    'detail': exc.messages[0],
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        log_action(
            request=request,
            action='UPDATE',
            entity='StudentScholarship',
            entity_id=scholarship.id,
            summary=(
                f"Bourse {scholarship.scholarship.name} "
                f"{scholarship.get_status_display().lower()} "
                f"pour {scholarship.enrollment.student.matricule}"
            ),
            changes={'status': new_status, 'reason': reason},
        )

        # Notifications
        student = scholarship.enrollment.student
        kind = {
            StudentScholarship.Status.APPROVED: 'SCHOLARSHIP_APPROVED',
            StudentScholarship.Status.REJECTED: 'SCHOLARSHIP_REJECTED',
            StudentScholarship.Status.REVOKED: 'SCHOLARSHIP_REJECTED',
        }[new_status]
        label = {
            StudentScholarship.Status.APPROVED: "Bourse approuvée",
            StudentScholarship.Status.REJECTED: "Bourse refusée",
            StudentScholarship.Status.REVOKED: "Bourse retirée",
        }[new_status]
        message = (
            f"{label} : {scholarship.scholarship.name} "
            f"({scholarship.scholarship.percentage} %) - "
            f"{student.matricule}."
        )
        if reason:
            message += f" Motif : {reason}"

        recipients = [student.user] if student.user_id else []
        notify(
            recipients, kind, label, message,
            link='/finances', entity='StudentScholarship',
            entity_id=scholarship.id,
        )
        notify_parents_of(
            student, kind, label, message,
            link='/finances', entity='StudentScholarship',
            entity_id=scholarship.id,
        )

        return Response(
            StudentScholarshipSerializer(scholarship).data
        )

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        return self._decision(request, StudentScholarship.Status.APPROVED)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        return self._decision(request, StudentScholarship.Status.REJECTED)

    @action(detail=True, methods=['post'])
    def revoke(self, request, pk=None):
        return self._decision(request, StudentScholarship.Status.REVOKED)


class FinanceDashboardView(APIView):
    """
    Tableau de bord financier agrégé (totaux, répartition par statut).
    """

    @extend_schema(responses=FinanceDashboardSerializer)
    def get(self, request):
        if request.user.role not in (
            'SUPERADMIN', 'DIRECTEUR', 'COMPTABLE',
        ):
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Accès réservé au personnel financier.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        from payments.models import Payment, PaymentAllocation

        fees = StudentFee.objects.exclude(status=StudentFee.Status.CANCELLED)

        total_due = fees.aggregate(total=Sum('net_amount'))['total'] or 0
        # Total validé sur les frais non annulés, en une seule requête
        # agrégée (au lieu d'un aggregate par frais).
        paid_total = (
            PaymentAllocation.objects.filter(
                payment__status=Payment.Status.VALIDATED,
            )
            .exclude(student_fee__status=StudentFee.Status.CANCELLED)
            .aggregate(total=Sum('amount'))['total']
            or 0
        )

        by_status = {
            row['status']: row['total']
            for row in fees.values('status').annotate(total=Sum('net_amount'))
        }

        return Response({
            'total_due': total_due,
            'total_paid': min(paid_total, total_due),
            'total_remaining': max(0, total_due - paid_total),
            'payment_percent': (
                round(min(100.0, paid_total / total_due * 100), 1)
                if total_due else 0.0
            ),
            'fees_by_status_amount': by_status,
            'fees_by_status_count': {
                row['status']: row['count']
                for row in fees.values('status').annotate(count=Count('id'))
            },
        })

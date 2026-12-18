
from django.db import transaction
from django.db.models import OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from accounts.permissions import FINANCE_ROLES, HasRole
from audit.services import log_action
from notifications.services import notify, notify_parents_of

from .models import PaymentSchedule, ScheduleInstallment, SchedulePolicy
from .serializers import (
    FlatInstallmentSerializer,
    InstallmentSerializer,
    PaymentScheduleCreateSerializer,
    PaymentScheduleSerializer,
    SchedulePolicySerializer,
)

DIRECTEUR_ROLES = ('SUPERADMIN', 'DIRECTEUR')


class SchedulePolicyViewSet(viewsets.ModelViewSet):
    """
    Règles d'échéancier définies par le directeur
    (montant de la première tranche, date limite commune).
    """

    serializer_class = SchedulePolicySerializer
    filterset_fields = ['academic_year', 'is_active']
    ordering_fields = ['created_at', 'balance_deadline']
    ordering = ['-created_at']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = SchedulePolicy.objects.select_related(
        'academic_year', 'configured_by',
    )

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*DIRECTEUR_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def perform_create(self, serializer):
        policy = serializer.save(configured_by=self.request.user)
        log_action(
            request=self.request,
            action='CREATE',
            entity='SchedulePolicy',
            entity_id=policy.id,
            summary=(
                f"Politique d'échéancier {policy.academic_year.name} "
                f"({policy.first_installment_amount} FCFA, "
                f"limite {policy.balance_deadline})"
            ),
        )


class PaymentScheduleViewSet(viewsets.ModelViewSet):
    """
    Propositions d'échéancier.

    - PARENT : consulte et propose pour ses enfants ;
    - DIRECTEUR : approuve ou refuse ;
    - Personnel : consultation seule.
    """

    serializer_class = PaymentScheduleSerializer
    search_fields = [
        'reference',
        'enrollment__student__matricule',
        'enrollment__student__last_name',
    ]
    filterset_fields = ['status', 'enrollment', 'policy']
    ordering_fields = ['created_at', 'deadline', 'status']
    ordering = ['-created_at']
    http_method_names = ['get', 'post', 'head']

    def get_permissions(self):
        if self.action == 'create':
            return [HasRole('PARENT', 'SUPERADMIN')]
        if self.action in ('approve', 'reject', 'cancel'):
            return [HasRole(*DIRECTEUR_ROLES)]
        if self.action == 'installment_list':
            # Liste plate de toutes les tranches : données financières
            # globales, réservées au personnel financier.
            return [HasRole(*FINANCE_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return PaymentSchedule.objects.none()
        user = self.request.user
        qs = PaymentSchedule.objects.select_related(
            'enrollment__student',
            'enrollment__academic_year',
            'policy',
            'requested_by',
            'reviewed_by',
        )
        # Tranches et solde de l'inscription calculés en une requête
        # (annotations + prefetch) au lieu d'un aggregate par ligne.
        from finance.models import StudentFee
        from payments.models import Payment, PaymentAllocation

        installments_qs = ScheduleInstallment.objects.annotate(
            paid_total=Coalesce(
                Sum(
                    'payment_allocations__amount',
                    filter=Q(
                        payment_allocations__payment__status=(
                            Payment.Status.VALIDATED
                        ),
                    ),
                ),
                Value(0),
            ),
        )
        due_subquery = (
            StudentFee.objects.filter(enrollment=OuterRef('enrollment_id'))
            .exclude(status=StudentFee.Status.CANCELLED)
            .values('enrollment')
            .annotate(total=Sum('net_amount'))
            .values('total')
        )
        paid_subquery = (
            PaymentAllocation.objects.filter(
                student_fee__enrollment=OuterRef('enrollment_id'),
                payment__status=Payment.Status.VALIDATED,
            )
            .values('student_fee__enrollment')
            .annotate(total=Sum('amount'))
            .values('total')
        )
        qs = qs.annotate(
            balance_remaining_calc=(
                Coalesce(Subquery(due_subquery), Value(0))
                - Coalesce(Subquery(paid_subquery), Value(0))
            ),
        ).prefetch_related(
            Prefetch('installments', queryset=installments_qs),
        )

        if user.role == 'PARENT':
            return qs.filter(
                enrollment__student__parent_links__parent__user=user,
                enrollment__student__parent_links__can_view_finances=True,
            ).distinct()
        if user.role == 'ETUDIANT':
            return qs.filter(enrollment__student__user=user)
        if user.role in ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'SCOLARITE'):
            return qs
        return qs.none()

    def create(self, request, *args, **kwargs):
        serializer = PaymentScheduleCreateSerializer(
            data=request.data,
            context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            # Un seul échéancier actif par inscription (contrainte
            # partielle en base) : contrôle explicite pour renvoyer 409.
            if PaymentSchedule.objects.filter(
                enrollment=data['_enrollment'],
                status__in=[
                    PaymentSchedule.Status.PENDING,
                    PaymentSchedule.Status.APPROVED,
                    PaymentSchedule.Status.COMPLETED,
                ],
            ).exists():
                return Response(
                    {'error': {
                        'code': 'schedule_exists',
                        'detail': (
                            "Un échéancier est déjà en cours pour cette "
                            "inscription : attendez son traitement ou "
                            "demandez son annulation."
                        ),
                    }},
                    status=status.HTTP_409_CONFLICT,
                )

            schedule = PaymentSchedule.objects.create(
                enrollment=data['_enrollment'],
                policy=data['_policy'],
                requested_by=request.user,
                total_amount=data['_total'],
                notes=data.get('notes', ''),
                status=PaymentSchedule.Status.PENDING,
            )

            for item in data['_installments']:
                ScheduleInstallment.objects.create(
                    payment_schedule=schedule,
                    installment_number=item['installment_number'],
                    due_date=item['due_date'],
                    amount=item['amount'],
                    notes=item.get('notes', ''),
                )

            schedule.full_clean()
            schedule.save()

        log_action(
            request=request,
            action='CREATE',
            entity='PaymentSchedule',
            entity_id=schedule.id,
            summary=(
                f"Proposition d'échéancier {schedule.reference} "
                f"({schedule.total_amount} FCFA, "
                f"{len(data['_installments'])} tranches)"
            ),
        )

        # Le directeur est prévenu de la proposition.
        from django.contrib.auth import get_user_model

        User = get_user_model()
        notify(
            User.objects.filter(role='DIRECTEUR', is_active=True),
            'SCHEDULE_PROPOSED',
            "Nouvelle proposition d'échéancier",
            (
                f"{schedule.enrollment.student.full_name} "
                f"({schedule.enrollment.student.matricule}) propose un "
                f"échéancier de {schedule.total_amount} FCFA en "
                f"{len(data['_installments'])} tranches."
            ),
            link='/schedules',
            entity='PaymentSchedule',
            entity_id=schedule.id,
        )

        return Response(
            PaymentScheduleSerializer(
                schedule, context={'request': request},
            ).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        schedule = self.get_object()

        if schedule.status != PaymentSchedule.Status.PENDING:
            return Response(
                {'error': {
                    'code': 'invalid_state',
                    'detail': "Seule une proposition en attente peut être approuvée.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from finance.services import enrollment_financial_summary

        remaining = enrollment_financial_summary(schedule.enrollment)['remaining']

        if schedule.total_amount > remaining:
            return Response(
                {'error': {
                    'code': 'balance_mismatch',
                    'detail': (
                        f"Le montant total ({schedule.total_amount} FCFA) "
                        f"dépasse le solde restant actuel ({remaining} FCFA). "
                        f"Une nouvelle proposition est nécessaire."
                    ),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        schedule.status = PaymentSchedule.Status.APPROVED
        schedule.reviewed_by = request.user
        schedule.reviewed_at = timezone.now()
        schedule.save(
            update_fields=['status', 'reviewed_by', 'reviewed_at', 'updated_at'],
        )

        schedule.full_clean()
        schedule.save(update_fields=['updated_at'])

        log_action(
            request=request,
            action='VALIDATE',
            entity='PaymentSchedule',
            entity_id=schedule.id,
            summary=(
                f"Approbation de l'échéancier {schedule.reference} "
                f"({schedule.total_amount} FCFA)"
            ),
        )

        message = (
            f"Votre échéancier {schedule.reference} a été approuvé "
            f"({schedule.total_amount} FCFA en "
            f"{schedule.installments.count()} tranches, "
            f"limite {schedule.deadline})."
        )
        notify(
            [schedule.requested_by],
            'SCHEDULE_APPROVED',
            "Échéancier approuvé",
            message,
            link='/schedules',
            entity='PaymentSchedule',
            entity_id=schedule.id,
        )
        notify_parents_of(
            schedule.enrollment.student,
            'SCHEDULE_APPROVED',
            "Échéancier approuvé",
            message,
            link='/schedules',
            entity='PaymentSchedule',
            entity_id=schedule.id,
        )

        return Response(
            PaymentScheduleSerializer(schedule, context={'request': request}).data
        )

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        schedule = self.get_object()
        reason = (request.data.get('reason') or '').strip()

        if schedule.status != PaymentSchedule.Status.PENDING:
            return Response(
                {'error': {
                    'code': 'invalid_state',
                    'detail': "Seule une proposition en attente peut être refusée.",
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

        schedule.status = PaymentSchedule.Status.REJECTED
        schedule.reviewed_by = request.user
        schedule.reviewed_at = timezone.now()
        schedule.rejection_reason = reason
        schedule.save(update_fields=[
            'status', 'reviewed_by', 'reviewed_at',
            'rejection_reason', 'updated_at',
        ])

        log_action(
            request=request,
            action='CANCEL',
            entity='PaymentSchedule',
            entity_id=schedule.id,
            summary=f"Refus de l'échéancier {schedule.reference}",
            changes={'reason': reason},
        )

        message = (
            f"Votre échéancier {schedule.reference} a été refusé. "
            f"Motif : {reason}"
        )
        notify(
            [schedule.requested_by],
            'SCHEDULE_REJECTED',
            "Échéancier refusé",
            message,
            link='/schedules',
            entity='PaymentSchedule',
            entity_id=schedule.id,
        )
        notify_parents_of(
            schedule.enrollment.student,
            'SCHEDULE_REJECTED',
            "Échéancier refusé",
            message,
            link='/schedules',
            entity='PaymentSchedule',
            entity_id=schedule.id,
        )

        return Response(
            PaymentScheduleSerializer(schedule, context={'request': request}).data
        )

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        """Annulation d'une proposition par le parent lui-même."""
        schedule = self.get_object()
        user = request.user

        if user.role not in ('PARENT', 'SUPERADMIN'):
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Annulation réservée au parent auteur.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        if user.role == 'PARENT' and schedule.requested_by_id != user.id:
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Vous ne pouvez annuler que vos propositions.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        if schedule.status != PaymentSchedule.Status.PENDING:
            return Response(
                {'error': {
                    'code': 'invalid_state',
                    'detail': "Seule une proposition en attente peut être annulée.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        schedule.status = PaymentSchedule.Status.CANCELLED
        schedule.save(update_fields=['status', 'updated_at'])

        log_action(
            request=request,
            action='CANCEL',
            entity='PaymentSchedule',
            entity_id=schedule.id,
            summary=f"Annulation de la proposition {schedule.reference}",
        )

        return Response(
            PaymentScheduleSerializer(schedule, context={'request': request}).data
        )

    @action(detail=True, methods=['get'])
    def installments(self, request, pk=None):
        schedule = self.get_object()
        return Response(
            InstallmentSerializer(
                schedule.installments.all(), many=True,
            ).data
        )

    @action(
        detail=False,
        methods=['get'],
        url_path='installments',
        url_name='installment-list',
    )
    def installment_list(self, request):
        """
        Liste plate de toutes les tranches (suivi comptable).

        Filtres : `status`, `due_before`, `due_after`,
        `overdue=true`, `search` (matricule / nom).
        """
        from payments.models import Payment

        today = timezone.localdate()
        qs = ScheduleInstallment.objects.select_related(
            'payment_schedule__enrollment__student',
        ).annotate(
            paid_total=Coalesce(
                Sum(
                    'payment_allocations__amount',
                    filter=Q(
                        payment_allocations__payment__status=(
                            Payment.Status.VALIDATED
                        ),
                    ),
                ),
                Value(0),
            ),
        )

        installment_status = request.query_params.get('status')
        if installment_status:
            qs = qs.filter(status=installment_status)

        due_before = request.query_params.get('due_before')
        if due_before:
            qs = qs.filter(due_date__lte=due_before)

        due_after = request.query_params.get('due_after')
        if due_after:
            qs = qs.filter(due_date__gte=due_after)

        if request.query_params.get('overdue') == 'true':
            qs = qs.filter(due_date__lt=today).exclude(
                status=ScheduleInstallment.Status.PAID,
            )

        search = request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(payment_schedule__enrollment__student__matricule__icontains=search)
                | Q(
                    payment_schedule__enrollment__student__last_name__icontains=search,
                )
                | Q(
                    payment_schedule__enrollment__student__first_name__icontains=search,
                )
            )

        qs = qs.order_by('due_date', 'installment_number')
        page = self.paginate_queryset(qs)
        serializer = FlatInstallmentSerializer(page, many=True)
        return self.get_paginated_response(serializer.data)

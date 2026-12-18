
from django.db.models import Count, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from accounts.permissions import HasRole
from audit.services import log_action
from finance.services import enrollment_financial_summary, generate_fees_for_enrollment
from notifications.services import notify, notify_parents_of

from .models import Enrollment
from .serializers import EnrollmentSerializer

WRITE_ROLES = ('SUPERADMIN', 'SCOLARITE')
VALIDATE_ROLES = ('SUPERADMIN', 'SCOLARITE', 'DIRECTEUR')
STAFF_ROLES = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'SCOLARITE')


class EnrollmentViewSet(viewsets.ModelViewSet):
    """Inscriptions et réinscriptions."""

    serializer_class = EnrollmentSerializer
    search_fields = [
        'reference',
        'student__matricule',
        'student__last_name',
        'student__first_name',
    ]
    filterset_fields = [
        'status',
        'academic_year',
        'program_level',
        'enrollment_type',
        'student',
    ]
    ordering_fields = ['enrollment_date', 'created_at', 'reference']
    ordering = ['-enrollment_date']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*WRITE_ROLES)]
        if self.action in ('validate', 'cancel'):
            return [HasRole(*VALIDATE_ROLES)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return Enrollment.objects.none()
        user = self.request.user
        from finance.models import StudentFee
        from payments.models import Payment, PaymentAllocation

        # Synthèse financière par inscription calculée en sous-requêtes
        # (une seule requête SQL pour la liste, au lieu d'un aggregate
        # par inscription lors de la sérialisation).
        non_cancelled_fees = StudentFee.objects.filter(
            enrollment=OuterRef('pk'),
        ).exclude(status=StudentFee.Status.CANCELLED)
        due_subquery = (
            non_cancelled_fees.values('enrollment')
            .annotate(total=Sum('net_amount'))
            .values('total')
        )
        fee_count_subquery = (
            non_cancelled_fees.values('enrollment')
            .annotate(total=Count('id'))
            .values('total')
        )
        paid_subquery = (
            PaymentAllocation.objects.filter(
                student_fee__enrollment=OuterRef('pk'),
                payment__status=Payment.Status.VALIDATED,
            )
            .values('student_fee__enrollment')
            .annotate(total=Sum('amount'))
            .values('total')
        )
        qs = Enrollment.objects.select_related(
            'student',
            'academic_year',
            'program_level__program',
            'program_level__level',
        ).annotate(
            fee_count=Count('fees', distinct=True),
            summary_due=Coalesce(Subquery(due_subquery), Value(0)),
            summary_paid=Coalesce(Subquery(paid_subquery), Value(0)),
            summary_fee_count=Coalesce(
                Subquery(fee_count_subquery), Value(0),
            ),
        )

        if user.role in STAFF_ROLES:
            return qs
        if user.role == 'ETUDIANT':
            return qs.filter(student__user=user)
        if user.role == 'PARENT':
            return qs.filter(
                student__parent_links__parent__user=user,
            ).distinct()
        return qs.none()

    @action(detail=True, methods=['post'])
    def validate(self, request, pk=None):
        """Valide l'inscription et génère automatiquement les frais."""
        enrollment = self.get_object()

        if enrollment.status == Enrollment.Status.VALIDATED:
            return Response(
                {'error': {
                    'code': 'already_validated',
                    'detail': "Cette inscription est déjà validée.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if enrollment.status == Enrollment.Status.CANCELLED:
            return Response(
                {'error': {
                    'code': 'cancelled',
                    'detail': "Une inscription annulée ne peut pas être validée.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrollment.status = Enrollment.Status.VALIDATED
        enrollment.validated_at = timezone.now()
        enrollment.save(update_fields=['status', 'validated_at', 'updated_at'])

        fees = generate_fees_for_enrollment(enrollment)

        log_action(
            request=request,
            action='VALIDATE',
            entity='Enrollment',
            entity_id=enrollment.id,
            summary=(
                f"Validation de l'inscription {enrollment.reference} "
                f"({len(fees)} frais générés)"
            ),
        )

        student = enrollment.student
        message = (
            f"Votre inscription {enrollment.reference} "
            f"({enrollment.academic_year.name}) est validée."
        )
        recipients = [student.user] if student.user_id else []
        notify(
            recipients,
            'ENROLLMENT_VALIDATED',
            "Inscription validée",
            message,
            link='/enrollments',
            entity='Enrollment',
            entity_id=enrollment.id,
        )
        notify_parents_of(
            student,
            'ENROLLMENT_VALIDATED',
            "Inscription validée",
            message,
            link='/enrollments',
            entity='Enrollment',
            entity_id=enrollment.id,
        )

        return Response(
            EnrollmentSerializer(enrollment, context={'request': request}).data
        )

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        enrollment = self.get_object()
        reason = (request.data.get('reason') or '').strip()

        if not reason:
            return Response(
                {'error': {
                    'code': 'reason_required',
                    'detail': "Le motif d'annulation est obligatoire.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Un frais payé bloque l'annulation.
        from finance.models import StudentFee
        from payments.services import paid_for_fee

        paid_fees = [
            fee for fee in enrollment.fees.exclude(
                status=StudentFee.Status.CANCELLED,
            )
            if paid_for_fee(fee) > 0
        ]

        if paid_fees:
            return Response(
                {'error': {
                    'code': 'payments_exist',
                    'detail': (
                        "Impossible d'annuler : des paiements validés "
                        "sont rattachés à cette inscription."
                    ),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrollment.status = Enrollment.Status.CANCELLED
        enrollment.notes = (
            enrollment.notes + f"\n[Annulation] {reason}"
        ).strip()
        enrollment.save(update_fields=['status', 'notes', 'updated_at'])

        for fee in enrollment.fees.exclude(status=StudentFee.Status.CANCELLED):
            fee.status = StudentFee.Status.CANCELLED
            fee.save(update_fields=['status', 'updated_at'])

        log_action(
            request=request,
            action='CANCEL',
            entity='Enrollment',
            entity_id=enrollment.id,
            summary=f"Annulation de l'inscription {enrollment.reference}",
            changes={'reason': reason},
        )

        return Response(
            EnrollmentSerializer(enrollment, context={'request': request}).data
        )

    @action(detail=True, methods=['get'])
    def fees(self, request, pk=None):
        """Frais générés pour cette inscription."""
        enrollment = self.get_object()

        user = request.user
        if user.role == 'SCOLARITE':
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Les données financières ne sont pas "
                              "accessibles à la scolarité.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        if user.role in ('PARENT', 'ETUDIANT'):
            if user.role == 'ETUDIANT':
                allowed = enrollment.student.user_id == user.id
            else:
                allowed = enrollment.student.parent_links.filter(
                    parent__user=user,
                    can_view_finances=True,
                ).exists()

            if not allowed:
                return Response(
                    {'error': {
                        'code': 'permission_denied',
                        'detail': "Accès refusé.",
                    }},
                    status=status.HTTP_403_FORBIDDEN,
                )

        from finance.serializers import StudentFeeSerializer

        fees = enrollment.fees.select_related('category').all()
        return Response({
            'summary': enrollment_financial_summary(enrollment),
            'fees': StudentFeeSerializer(
                fees, many=True, context={'request': request},
            ).data,
        })

    @action(detail=False, methods=['get'])
    def mine(self, request):
        """Inscriptions de l'utilisateur connecté (parent / étudiant)."""
        if request.user.role not in ('PARENT', 'ETUDIANT'):
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Endpoint réservé aux parents et étudiants.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        qs = self.get_queryset().filter(status=Enrollment.Status.VALIDATED)

        student_id = request.query_params.get('student')
        if student_id:
            qs = qs.filter(student_id=student_id)

        return Response(
            EnrollmentSerializer(
                qs, many=True, context={'request': request},
            ).data
        )

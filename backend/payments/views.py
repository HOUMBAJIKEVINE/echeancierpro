
from django.db.models import OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import HasRole, user_can_access_student
from enrollments.models import Enrollment
from finance.services import enrollment_financial_summary

from .filters import PaymentFilter
from .models import Payment, PaymentAllocation
from .serializers import (
    PaymentActionSerializer,
    PaymentCorrectSerializer,
    PaymentCreateSerializer,
    PaymentCorrectionSerializer,
    PaymentSearchSerializer,
    PaymentSerializer,
)
from .services import (
    PaymentError,
    cancel_payment,
    correct_payment,
    paid_for_enrollment,
    register_payment,
    validate_payment,
)

STAFF_FINANCE = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE')
VALIDATORS = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE')
EDITORS = ('SUPERADMIN', 'COMPTABLE')


class PaymentViewSet(viewsets.ModelViewSet):
    """
    Enregistrement des paiements effectués auprès de l'établissement.

    - COMPTABLE : crée, corrige, valide, annule ;
    - DIRECTEUR : valide et annule ;
    - PARENT / ÉTUDIANT : lecture seule de leurs paiements validés.
    """

    serializer_class = PaymentSerializer
    search_fields = [
        'reference',
        'official_receipt_reference',
        'enrollment__reference',
        'enrollment__student__matricule',
        'enrollment__student__last_name',
        'enrollment__student__first_name',
    ]
    filterset_class = PaymentFilter
    ordering_fields = ['payment_date', 'created_at', 'amount']
    ordering = ['-payment_date', '-created_at']
    # Aucune modification directe : les changements passent uniquement
    # par les actions métier `validate`, `cancel` et `correct`, qui
    # contrôlent les rôles, l'état du paiement et le journal d'audit.
    http_method_names = ['get', 'post', 'head']

    def get_permissions(self):
        if self.action == 'create':
            return [HasRole(*EDITORS)]
        if self.action == 'correct':
            return [HasRole(*EDITORS)]
        if self.action in ('validate', 'cancel'):
            return [HasRole(*VALIDATORS)]
        from rest_framework.permissions import IsAuthenticated

        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return Payment.objects.none()
        user = self.request.user
        fee_paid = (
            PaymentAllocation.objects.filter(
                student_fee=OuterRef('student_fee_id'),
                payment__status=Payment.Status.VALIDATED,
            )
            .values('student_fee')
            .annotate(total=Sum('amount'))
            .values('total')
        )
        qs = Payment.objects.select_related(
            'enrollment__student',
            'enrollment__academic_year',
            'enrollment__program_level__program',
            'student_fee__category',
            'schedule_installment',
            'created_by',
            'validated_by',
        ).annotate(
            fee_paid_total=Coalesce(Subquery(fee_paid), Value(0)),
        )

        if user.role in STAFF_FINANCE:
            return qs

        # Parents et étudiants : uniquement leurs paiements validés.
        if user.role == 'ETUDIANT':
            return qs.filter(
                enrollment__student__user=user,
                status=Payment.Status.VALIDATED,
            )

        if user.role == 'PARENT':
            # Le droit « voir les finances » est exigé sur le même
            # lien parent-enfant (les deux conditions partagent la
            # même jointure : même ligne de lien vérifiée).
            return qs.filter(
                enrollment__student__parent_links__parent__user=user,
                enrollment__student__parent_links__can_view_finances=True,
                status=Payment.Status.VALIDATED,
            ).distinct()

        return qs.none()

    def create(self, request, *args, **kwargs):
        serializer = PaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            payment = register_payment(
                enrollment=data['_enrollment'],
                student_fee=data['_student_fee'],
                amount=data['amount'],
                payment_date=data['payment_date'],
                method=data['method'],
                official_receipt_reference=data['official_receipt_reference'],
                schedule_installment=data['_installment'],
                notes=data.get('notes', ''),
                created_by=request.user,
                request=request,
            )
        except PaymentError as exc:
            return Response(
                {'error': {
                    'code': 'payment_rejected',
                    'detail': exc.messages[0],
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        out = PaymentSerializer(payment, context={'request': request})
        return Response(out.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def validate(self, request, pk=None):
        payment = self.get_object()
        serializer = PaymentActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            payment = validate_payment(payment, user=request.user, request=request)
        except PaymentError as exc:
            return Response(
                {'error': {'code': 'payment_rejected', 'detail': exc.messages[0]}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            PaymentSerializer(payment, context={'request': request}).data
        )

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        payment = self.get_object()
        serializer = PaymentActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        reason = serializer.validated_data.get('reason', '')
        if not reason:
            return Response(
                {'error': {
                    'code': 'reason_required',
                    'detail': "Le motif d'annulation est obligatoire.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payment = cancel_payment(
                payment,
                user=request.user,
                reason=reason,
                request=request,
            )
        except PaymentError as exc:
            return Response(
                {'error': {'code': 'payment_rejected', 'detail': exc.messages[0]}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            PaymentSerializer(payment, context={'request': request}).data
        )

    @action(detail=True, methods=['post'])
    def correct(self, request, pk=None):
        payment = self.get_object()
        serializer = PaymentCorrectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            payment = correct_payment(
                payment,
                changes=data['changes'],
                reason=data['reason'],
                user=request.user,
                request=request,
            )
        except PaymentError as exc:
            return Response(
                {'error': {'code': 'payment_rejected', 'detail': exc.messages[0]}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            PaymentSerializer(payment, context={'request': request}).data
        )

    @action(detail=True, methods=['get'])
    def corrections(self, request, pk=None):
        payment = self.get_object()
        serializer = PaymentCorrectionSerializer(
            payment.corrections.select_related('corrected_by').all(),
            many=True,
        )
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def summary(self, request):
        """
        Synthèse financière d'une inscription.

        `?enrollment=<id>` pour le personnel, ou auto-déduit pour un
        parent/étudiant via `?student=<id>`.
        """
        enrollment = self._resolve_enrollment(request)
        if enrollment is None:
            return Response(
                {'error': {
                    'code': 'missing_parameter',
                    'detail': "Paramètre 'enrollment' ou 'student' requis.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not user_can_access_student(
            request.user,
            enrollment.student,
            # SCOLARITE : jamais de finances. PARENT : uniquement si
            # le lien parent-enfant autorise la consultation.
            require_finances=(
                request.user.role in ('SCOLARITE', 'PARENT')
            ),
        ):
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Accès refusé à cette situation financière.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        data = enrollment_financial_summary(enrollment)
        data['paid'] = paid_for_enrollment(enrollment)
        data['student'] = {
            'id': str(enrollment.student_id),
            'matricule': enrollment.student.matricule,
            'full_name': enrollment.student.full_name,
        }
        return Response(data)

    def _resolve_enrollment(self, request):
        enrollment_id = request.query_params.get('enrollment')
        if enrollment_id:
            try:
                return Enrollment.objects.select_related(
                    'student', 'academic_year', 'program_level',
                ).get(pk=enrollment_id)
            except (Enrollment.DoesNotExist, ValueError):
                return None

        student_id = request.query_params.get('student')
        if student_id and request.user.role in ('PARENT', 'ETUDIANT'):
            qs = Enrollment.objects.select_related(
                'student', 'academic_year', 'program_level',
            ).filter(status=Enrollment.Status.VALIDATED)

            if request.user.role == 'ETUDIANT':
                qs = qs.filter(student__user=request.user)
            else:
                qs = qs.filter(
                    student__parent_links__parent__user=request.user,
                ).distinct()

            if student_id:
                qs = qs.filter(student_id=student_id)

            return qs.order_by('-enrollment_date').first()

        return None


class PaymentSearchView(APIView):
    """
    Recherche multi-critères pour le comptable :
    matricule, nom d'étudiant, référence de paiement ou de reçu.
    """

    @extend_schema(
        responses=PaymentSearchSerializer,
        parameters=[
            OpenApiParameter(
                'q',
                type=OpenApiTypes.STR,
                required=False,
                description=(
                    "Matricule, nom, référence de paiement ou de reçu."
                ),
            ),
            OpenApiParameter(
                'status',
                type=OpenApiTypes.STR,
                required=False,
                enum=Payment.Status.values,
                description="Statut du paiement.",
            ),
            OpenApiParameter(
                'date_from',
                type=OpenApiTypes.DATE,
                required=False,
                description="Date de paiement minimale (YYYY-MM-DD).",
            ),
            OpenApiParameter(
                'date_to',
                type=OpenApiTypes.DATE,
                required=False,
                description="Date de paiement maximale (YYYY-MM-DD).",
            ),
        ],
    )
    def get(self, request):
        if request.user.role not in STAFF_FINANCE:
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Recherche réservée au personnel financier.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        query = (request.query_params.get('q') or '').strip()

        qs = Payment.objects.select_related(
            'enrollment__student',
            'enrollment__program_level__program',
            'student_fee__category',
        )

        if query:
            qs = qs.filter(
                Q(reference__icontains=query)
                | Q(official_receipt_reference__icontains=query)
                | Q(enrollment__student__matricule__icontains=query)
                | Q(enrollment__student__last_name__icontains=query)
                | Q(enrollment__student__first_name__icontains=query)
                | Q(enrollment__reference__icontains=query)
            )

        status_filter = request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)

        # Filtres de période
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        if date_from:
            qs = qs.filter(payment_date__gte=date_from)
        if date_to:
            qs = qs.filter(payment_date__lte=date_to)

        results = qs.order_by('-payment_date')[:25]

        return Response({
            'count': results.count(),
            'results': PaymentSerializer(
                results,
                many=True,
                context={'request': request},
            ).data,
        })

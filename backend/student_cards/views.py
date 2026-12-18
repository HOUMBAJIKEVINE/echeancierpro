
import base64
import io

import qrcode
from django.conf import settings
from django.core import signing
from django.http import Http404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import user_can_access_student
from enrollments.models import Enrollment
from finance.services import enrollment_financial_summary

from .serializers import CardVerifySerializer, StudentCardSerializer

CARD_SALT = settings.CARD_SIGNING_SALT
CARD_MAX_AGE = 60 * 60 * 24 * 365  # validité d'une année


def build_card_payload(enrollment, request):
    """Construit les données de la carte numérique étudiante."""
    student = enrollment.student
    summary = enrollment_financial_summary(enrollment)

    program = enrollment.program_level.program
    level = enrollment.program_level.level

    token = signing.dumps(
        {'enrollment': str(enrollment.id)},
        salt=CARD_SALT,
    )

    verify_url = request.build_absolute_uri(
        f"/api/v1/student-cards/verify/?token={token}"
    )

    # QR : uniquement un jeton signé vers la vérification serveur.
    # Aucune donnée financière n'est encodée dans l'image.
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(verify_url)
    qr.make(fit=True)

    image = qr.make_image(fill_color='black', back_color='white')
    buffer = io.BytesIO()
    image.save(buffer, format='PNG')
    qr_png = base64.b64encode(buffer.getvalue()).decode('ascii')

    photo_url = None
    if student.photo:
        photo_url = request.build_absolute_uri(student.photo.url)

    year_end = enrollment.academic_year.end_date

    return {
        'card_number': f"CART-{enrollment.reference}",
        'student': {
            'matricule': student.matricule,
            'full_name': student.full_name,
            'photo_url': photo_url,
            'gender': student.gender,
            'date_of_birth': student.date_of_birth.isoformat(),
        },
        'academic': {
            'program': program.name,
            'program_code': program.code,
            'level': level.name,
            'level_code': level.code,
            'academic_year': enrollment.academic_year.name,
            'enrollment_reference': enrollment.reference,
            'enrollment_date': enrollment.enrollment_date.isoformat(),
        },
        'financials': {
            'total_due': summary['total_due'],
            'total_paid': summary['total_paid'],
            'remaining': summary['remaining'],
            'payment_percent': summary['payment_percent'],
            'payment_status': _payment_status(summary),
        },
        'validity': {
            'issued_at': timezone.now().isoformat(),
            'valid_until': year_end.isoformat(),
        },
        'qr': {
            'image': f"data:image/png;base64,{qr_png}",
            'verify_url': verify_url,
            'token': token,
        },
    }


def _payment_status(summary):
    if summary['total_due'] == 0:
        return 'NO_FEES'
    if summary['remaining'] == 0:
        return 'SETTLED'
    if summary['total_paid'] > 0:
        return 'PARTIAL'
    return 'PENDING'


class StudentCardView(APIView):
    """
    Carte numérique d'un étudiant.

    Données financières validées les plus récentes calculées côté
    serveur. Le QR ne contient qu'un jeton signé.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(
        responses=StudentCardSerializer,
        parameters=[
            OpenApiParameter(
                'enrollment',
                type=OpenApiTypes.UUID,
                required=False,
                description="UUID de l'inscription validée.",
            ),
            OpenApiParameter(
                'student',
                type=OpenApiTypes.UUID,
                required=False,
                description="UUID de l'étudiant (si non précisé : soi-même).",
            ),
        ],
    )
    def get(self, request):
        enrollment = self._resolve(request)
        if enrollment is None:
            return Response(
                {'error': {
                    'code': 'not_found',
                    'detail': (
                        "Aucune inscription validée trouvée pour ces "
                        "paramètres."
                    ),
                }},
                status=status.HTTP_404_NOT_FOUND,
            )

        student = enrollment.student
        if not user_can_access_student(
            request.user,
            student,
            require_finances=(request.user.role == 'SCOLARITE'),
        ):
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Accès refusé à cette carte.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        payload = build_card_payload(enrollment, request)

        # Un parent sans droit financier reçoit la carte sans le bloc
        # financier (masquage serveur, pas seulement interface).
        if request.user.role == 'PARENT':
            from students.models import StudentParent

            link = StudentParent.objects.filter(
                student=student,
                parent__user=request.user,
                parent__is_active=True,
            ).first()
            if link is None or not link.can_view_finances:
                payload['financials'] = None

        return Response(payload)

    def _resolve(self, request):
        enrollment_id = request.query_params.get('enrollment')
        student_id = request.query_params.get('student')
        user = request.user

        qs = Enrollment.objects.filter(
            status=Enrollment.Status.VALIDATED,
        ).select_related(
            'student',
            'academic_year',
            'program_level__program',
            'program_level__level',
        )

        if enrollment_id:
            qs = qs.filter(pk=enrollment_id)
        elif student_id:
            qs = qs.filter(student_id=student_id)
            if user.role == 'ETUDIANT':
                qs = qs.filter(student__user=user)
            elif user.role == 'PARENT':
                qs = qs.filter(
                    student__parent_links__parent__user=user,
                )
        else:
            # Dernière inscription valide de l'utilisateur.
            if user.role == 'ETUDIANT':
                qs = qs.filter(student__user=user)
            elif user.role == 'PARENT':
                qs = qs.filter(
                    student__parent_links__parent__user=user,
                ).distinct()
            else:
                return None

        return qs.order_by('-enrollment_date').first()


class CardVerifyView(APIView):
    """
    Vérification serveur d'une carte par son QR code.

    Endpoint public : le jeton signé est vérifié puis seules des
    informations non sensibles sont retournées (identité, validité,
    statut de paiement indicatif — jamais les montants).
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        responses=CardVerifySerializer,
        parameters=[
            OpenApiParameter(
                'token',
                type=OpenApiTypes.STR,
                required=True,
                description="Jeton signé encodé dans le QR de la carte.",
            ),
        ],
    )
    def get(self, request):
        token = request.query_params.get('token', '')

        if not token:
            return Response(
                {'error': {
                    'code': 'missing_token',
                    'detail': "Jeton de carte manquant.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payload = signing.loads(
                token,
                salt=CARD_SALT,
                max_age=CARD_MAX_AGE,
            )
        except signing.BadSignature:
            return Response(
                {
                    'valid': False,
                    'reason': 'invalid_token',
                    'detail': (
                        "Jeton invalide ou expiré : la carte présentée "
                        "n'est pas authentique."
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrollment = Enrollment.objects.filter(
            pk=payload.get('enrollment'),
            status=Enrollment.Status.VALIDATED,
        ).select_related(
            'student',
            'academic_year',
            'program_level__program',
            'program_level__level',
        ).first()

        if enrollment is None:
            return Response(
                {
                    'valid': False,
                    'reason': 'unknown_card',
                    'detail': (
                        "Cette carte ne correspond à aucune inscription "
                        "validée."
                    ),
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        summary = enrollment_financial_summary(enrollment)
        student = enrollment.student

        return Response({
            'valid': True,
            'card_number': f"CART-{enrollment.reference}",
            'student': {
                'matricule': student.matricule,
                'full_name': student.full_name,
                'gender': student.gender,
            },
            'academic': {
                'program': enrollment.program_level.program.name,
                'level': enrollment.program_level.level.name,
                'academic_year': enrollment.academic_year.name,
            },
            'payment_status': _payment_status(summary),
            'payment_percent': summary['payment_percent'],
            'valid_until': enrollment.academic_year.end_date.isoformat(),
            'checked_at': timezone.now().isoformat(),
            'disclaimer': (
                "Vérification ÉchéancierPro : les montants exacts ne "
                "sont communiqués qu'aux personnes autorisées via "
                "l'application."
            ),
        })

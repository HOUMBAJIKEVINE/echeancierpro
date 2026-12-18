
import logging

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.db import IntegrityError
from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import Throttled
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger('echeancierpro')


def _format_error(code, detail, field=None):
    error = {'code': code, 'detail': detail}
    if field:
        error['field'] = field
    return error


def api_exception_handler(exc, context):
    """
    Gestion uniforme des erreurs de l'API.

    Toute réponse d'erreur possède la forme :
    {"error": {"code": "...", "detail": "...", "field": "..."}}
    """
    if isinstance(exc, DjangoPermissionDenied):
        return Response(
            {'error': _format_error(
                'permission_denied',
                "Vous n'êtes pas autorisé à effectuer cette opération.",
            )},
            status=status.HTTP_403_FORBIDDEN,
        )

    if isinstance(exc, Throttled):
        # Trop de requêtes (force brute) : réponse 429 au format uniforme.
        wait_seconds = getattr(exc, 'wait', None)
        detail = "Trop de requêtes effectuées."
        if wait_seconds:
            detail += f" Réessayez dans {int(wait_seconds) + 1} secondes."
        return Response(
            {'error': _format_error('rate_limited', detail)},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    if isinstance(exc, IntegrityError):
        # Violation de contrainte d'intégrité : DRF ne génère pas de
        # réponse, le cas doit être traité avant le repli serveur.
        logger.warning("Contrainte d'intégrité violée : %s", exc)
        return Response(
            {'error': _format_error(
                'integrity_error',
                "Cette opération contredit une contrainte de données "
                "(doublon ou dépendance).",
            )},
            status=status.HTTP_409_CONFLICT,
        )

    response = drf_exception_handler(exc, context)

    if response is None:
        logger.exception(
            "Erreur non gérée : %s",
            exc,
            exc_info=exc,
        )
        return Response(
            {'error': _format_error(
                'server_error',
                "Une erreur interne est survenue. Réessayez plus tard.",
            )},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if isinstance(exc, Http404):
        response.data = {'error': _format_error(
            'not_found',
            "La ressource demandée n'existe pas ou n'est pas accessible.",
        )}
        return response

    if isinstance(exc, (ValueError,)) and response.status_code == 400:
        response.data = {'error': _format_error(
            'validation_error',
            str(exc) or 'Données invalides.',
        )}
        return response

    # Validation DRF : {"champ": ["message", ...]}
    if response.status_code == 400 and isinstance(response.data, dict):
        if 'detail' in response.data and len(response.data) == 1:
            response.data = {'error': _format_error(
                'bad_request',
                str(response.data['detail']),
            )}
        else:
            field, messages = next(iter(response.data.items()))
            detail = messages[0] if isinstance(messages, list) else str(messages)
            response.data = {'error': _format_error(
                'validation_error',
                str(detail),
                field=str(field),
            )}
        return response

    if isinstance(response.data, dict) and 'detail' in response.data:
        response.data = {'error': _format_error(
            'error',
            str(response.data['detail']),
        )}

    return response

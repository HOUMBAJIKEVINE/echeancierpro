
from rest_framework.permissions import BasePermission, SAFE_METHODS

# Rôles disposant d'un accès complet à l'administration.
ADMIN_ROLES = ('SUPERADMIN',)

# Rôles disposant d'un accès opérationnel aux données académiques
# et financières (lecture + actions métier).
STAFF_ROLES = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'SCOLARITE')

# Rôles pouvant voir les données financières globales.
FINANCE_ROLES = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE')


class HasRole(BasePermission):
    """
    Autorise l'accès selon le rôle de l'utilisateur.

    Usage : `permission_classes = [HasRole('COMPTABLE', 'DIRECTEUR')]`
    """

    message = "Votre rôle ne permet pas d'effectuer cette opération."

    def __init__(self, *roles):
        self.roles = tuple(roles)

    def __call__(self):
        # DRF instancie les classes de permission : un objet passé en
        # instance doit rester utilisable tel quel.
        return self

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user.role in self.roles


def role(*roles):
    """Fabrique une classe de permission limitée à `roles`."""
    return HasRole(*roles)


class IsStaffRole(HasRole):
    """Tout membre du personnel (hors comptes PARENT/ETUDIANT)."""

    def __init__(self):
        super().__init__(*STAFF_ROLES)


class IsAdminRole(HasRole):
    def __init__(self):
        super().__init__(*ADMIN_ROLES)


class CanViewApiDocs(HasRole):
    """Schéma OpenAPI et Swagger : réservés à la direction."""

    def __init__(self):
        super().__init__('SUPERADMIN', 'DIRECTEUR')


class IsReadOrCreate(BasePermission):
    """
    Autorise les requêtes en lecture pour tout authentifié et
    restreint l'écriture aux rôles autorisés déclarés par la vue.
    """

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False

        if request.method in SAFE_METHODS:
            return True

        allowed = getattr(view, 'write_roles', None)
        if allowed is None:
            return False

        return request.user.role in allowed


def user_can_access_student(user, student, *, require_finances=False):
    """
    Contrôle d'accès objet : un parent/étudiant n'accède qu'à ses
    propres données, et aucun utilisateur n'accède à celles des autres
    familles.
    """
    if not user or not user.is_authenticated:
        return False

    if user.role in STAFF_ROLES:
        if require_finances and user.role == 'SCOLARITE':
            # La scolarité gère les dossiers, pas les données financières.
            return False
        return True

    if user.role == 'ETUDIANT':
        return student.user_id == user.id

    if user.role == 'PARENT':
        from students.models import StudentParent

        link = StudentParent.objects.filter(
            student=student,
            parent__user=user,
            parent__is_active=True,
        ).first()

        if link is None:
            return False

        if require_finances:
            return link.can_view_finances

        return True

    return False

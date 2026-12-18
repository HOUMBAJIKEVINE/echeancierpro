
from rest_framework_simplejwt.tokens import RefreshToken


class TokenMixin:
    """Aide à l'authentification des tests API."""

    def token_for(self, user):
        return str(RefreshToken.for_user(user).access_token)

    def auth(self, user):
        self.client.credentials(
            HTTP_AUTHORIZATION=f'Bearer {self.token_for(user)}',
        )
        return user

    def auth_role(self, role):
        return self.auth(self.users[role])

    def logout(self):
        self.client.credentials()

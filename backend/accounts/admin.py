
import uuid

from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import User
from .forms import CustomUserCreationForm, CustomUserChangeForm


@admin.register(User)
class UserAdmin(BaseUserAdmin):

    add_form = CustomUserCreationForm
    form = CustomUserChangeForm
    model = User

    list_display = (
        "email",
        "first_name",
        "last_name",
        "role",
        "phone",
        "is_active",
        "is_staff",
    )

    list_filter = (
        "role",
        "is_active",
        "is_staff",
    )

    search_fields = (
        "email",
        "first_name",
        "last_name",
        "phone",
    )

    ordering = ("email",)

    fieldsets = (
        ("Authentification", {
            "fields": (
                "email",
                "password",
            )
        }),
        ("Informations personnelles", {
            "fields": (
                "first_name",
                "last_name",
                "phone",
            )
        }),
        ("Rôle et permissions", {
            "fields": (
                "role",
                "is_active",
                "is_staff",
                "is_superuser",
                "groups",
                "user_permissions",
            )
        }),
        ("Dates importantes", {
            "fields": (
                "last_login",
                "date_joined",
            )
        }),
    )

    add_fieldsets = (
        ("Création du compte", {
            "classes": ("wide",),
            "fields": (
                "email",
                "first_name",
                "last_name",
                "role",
                "phone",
                "password1",
                "password2",
            ),
        }),
    )

    def save_model(self, request, obj, form, change):
        if not obj.username:
            obj.username = uuid.uuid4().hex

        super().save_model(request, obj, form, change)

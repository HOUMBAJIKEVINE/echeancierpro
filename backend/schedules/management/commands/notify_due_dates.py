
import datetime as dt

from django.core.management.base import BaseCommand
from django.utils import timezone

from notifications.services import notify, notify_parents_of
from schedules.models import ScheduleInstallment, PaymentSchedule

REMINDER_DAYS = 3


class Command(BaseCommand):
    help = (
        "Envoie les rappels d'échéances : tranches arrivant à échéance "
        "dans les 3 jours et tranches en retard. À planifier quotidiennement "
        "(cron / planificateur de tâches)."
    )

    def handle(self, *args, **options):
        today = timezone.localdate()
        horizon = today + dt.timedelta(days=REMINDER_DAYS)

        upcoming = ScheduleInstallment.objects.filter(
            payment_schedule__status=PaymentSchedule.Status.APPROVED,
            status__in=[
                ScheduleInstallment.Status.PENDING,
                ScheduleInstallment.Status.PARTIAL,
            ],
            due_date__range=[today, horizon],
        ).select_related(
            'payment_schedule__enrollment__student',
            'payment_schedule__requested_by',
        )

        overdue = ScheduleInstallment.objects.filter(
            payment_schedule__status=PaymentSchedule.Status.APPROVED,
            status__in=[
                ScheduleInstallment.Status.PENDING,
                ScheduleInstallment.Status.PARTIAL,
                ScheduleInstallment.Status.OVERDUE,
            ],
            due_date__lt=today,
        ).select_related(
            'payment_schedule__enrollment__student',
            'payment_schedule__requested_by',
        )

        sent = 0

        for installment in upcoming:
            schedule = installment.payment_schedule
            student = schedule.enrollment.student

            message = (
                f"Échéance {installment.installment_number} de "
                f"{schedule.reference} : {installment.amount} FCFA "
                f"à régler avant le {installment.due_date} "
                f"({student.matricule})."
            )

            recipients = [schedule.requested_by] if schedule.requested_by_id else []
            notify(
                recipients,
                'DUE_REMINDER',
                "Rappel d'échéance",
                message,
                link='/schedules',
                entity='ScheduleInstallment',
                entity_id=installment.id,
            )
            notify_parents_of(
                student,
                'DUE_REMINDER',
                "Rappel d'échéance",
                message,
                link='/schedules',
                entity='ScheduleInstallment',
                entity_id=installment.id,
            )
            sent += 1

        for installment in overdue:
            schedule = installment.payment_schedule
            student = schedule.enrollment.student

            days_late = (today - installment.due_date).days

            if installment.status != ScheduleInstallment.Status.OVERDUE:
                installment.status = ScheduleInstallment.Status.OVERDUE
                installment.save(update_fields=['status', 'updated_at'])

            message = (
                f"Échéance {installment.installment_number} de "
                f"{schedule.reference} en retard de {days_late} jour(s) : "
                f"{installment.amount} FCFA ({student.matricule})."
            )

            recipients = [schedule.requested_by] if schedule.requested_by_id else []
            notify(
                recipients,
                'OVERDUE',
                "Échéance dépassée",
                message,
                link='/schedules',
                entity='ScheduleInstallment',
                entity_id=installment.id,
            )
            notify_parents_of(
                student,
                'OVERDUE',
                "Échéance dépassée",
                message,
                link='/schedules',
                entity='ScheduleInstallment',
                entity_id=installment.id,
            )
            sent += 1

        self.stdout.write(
            self.style.SUCCESS(f"{sent} notification(s) d'échéance envoyée(s).")
        )

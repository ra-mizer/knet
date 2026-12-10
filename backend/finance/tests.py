import shutil
import tempfile
from datetime import date, timedelta
from decimal import Decimal

from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from documents.models import Document

from .models import AutoDraft, BudgetLine, Invoice, Paycheck, PaymentMethod, PayRate, Payment

PASSWORD = "a-strong-test-password-1"


def make_user(email, role, first="Dana"):
    return User.objects.create_user(email=email, password=PASSWORD, first_name=first, last_name="D", role=role)


class FinanceTestCase(APITestCase):
    def setUp(self):
        # Keep uploads out of the real private folder.
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        field = Document._meta.get_field("file")
        original = field.storage
        field.storage = FileSystemStorage(location=folder)
        self.addCleanup(setattr, field, "storage", original)

        self.director = make_user("director@test.com", User.Role.DIRECTOR, "Coach")
        self.staff = make_user("staff@test.com", User.Role.STAFF, "Jimmy")
        self.card = PaymentMethod.objects.create(name="Production Amex", kind="card", last_digits="1004")
        self.client.force_authenticate(self.director)

    def receipt(self, person, amount="20.00", **extra):
        return Document.objects.create(
            title="Tape", category="receipt", file="r.pdf", uploaded_by=person, amount=Decimal(amount), **extra
        )


class PermissionTests(FinanceTestCase):
    def test_staff_are_kept_out(self):
        self.client.force_authenticate(self.staff)
        for path in ["payment-methods", "invoices", "auto-drafts", "payments", "deposits", "paychecks", "payroll",
                     "overview", "calendar"]:
            self.assertEqual(self.client.get(f"/api/finance/{path}/").status_code, 403, path)


class PaymentMethodTests(FinanceTestCase):
    def test_last_digits_must_be_four_digits(self):
        response = self.client.post("/api/finance/payment-methods/", {"name": "Chase", "kind": "bank", "last_digits": "12"})
        self.assertEqual(response.status_code, 400)
        response = self.client.post("/api/finance/payment-methods/", {"name": "Chase", "kind": "bank", "last_digits": "12345"})
        self.assertEqual(response.status_code, 400)

    def test_amex_cards_take_five_digits(self):
        url = "/api/finance/payment-methods/"
        amex = {"name": "Travel card", "kind": "card", "institution": "American Express"}
        self.assertEqual(self.client.post(url, {**amex, "last_digits": "0005"}).status_code, 400)
        response = self.client.post(url, {**amex, "last_digits": "10005"})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["label"], "Travel card ending 10005")
        # Changing an Amex card to another issuer needs four again.
        response = self.client.patch(f"{url}{response.data['id']}/", {"institution": "Chase"})
        self.assertIn("last_digits", response.data)
        # An "Amex" bank account isn't a card.
        response = self.client.post(url, {"name": "Amex savings", "kind": "bank", "last_digits": "1234"})
        self.assertEqual(response.status_code, 201, response.data)

    def test_uses_counts_what_points_at_it(self):
        Payment.objects.create(paid_on=date(2026, 10, 1), payee="X", amount=1, payment_method=self.card)
        data = self.client.get(f"/api/finance/payment-methods/{self.card.pk}/").data
        self.assertEqual((data["uses"], data["label"]), (1, "Production Amex ending 1004"))


class InvoiceTests(FinanceTestCase):
    def test_upload_files_it_under_documents(self):
        response = self.client.post(
            "/api/finance/invoices/",
            {"vendor": "Puff 'n Stuff", "number": "4471", "amount": "812.50",
             "file": SimpleUploadedFile("inv.pdf", b"%PDF")},
            format="multipart",
        )
        self.assertEqual(response.status_code, 201, response.data)
        document = Document.objects.get(pk=response.data["document_id"])
        self.assertEqual((document.category, document.title), ("invoice", "Invoice 4471: Puff 'n Stuff"))

    def test_paying_records_an_outgoing_payment_and_undo_reverts(self):
        invoice = Invoice.objects.create(vendor="Moving Picture", number="88", amount=Decimal("1500.00"))
        response = self.client.post(
            f"/api/finance/invoices/{invoice.pk}/pay/", {"payment_method": self.card.pk, "reference": "ACH 1"}
        )
        self.assertEqual(response.data["status"], "paid")
        payment = Payment.objects.get()
        self.assertEqual((payment.kind, payment.amount, payment.invoice), ("vendor", Decimal("1500.00"), invoice))
        self.assertEqual(self.client.post(f"/api/finance/invoices/{invoice.pk}/pay/").status_code, 400)

        self.client.delete(f"/api/finance/payments/{payment.pk}/")
        invoice.refresh_from_db()
        self.assertEqual((invoice.status, invoice.paid_on), ("unpaid", None))

    def test_due_before_issue_rejected(self):
        data = {"vendor": "X", "amount": "1", "issued_on": "2026-10-05", "due_on": "2026-10-01"}
        self.assertEqual(self.client.post("/api/finance/invoices/", data).status_code, 400)


class AutoDraftTests(FinanceTestCase):
    def test_recording_pays_and_moves_to_next_month(self):
        draft = AutoDraft.objects.create(payee="Insurer", amount=Decimal("300"), frequency="monthly",
                                         next_on=date(2027, 1, 31))
        response = self.client.post(f"/api/finance/auto-drafts/{draft.pk}/record/")
        self.assertEqual(response.data["next_on"], "2027-02-28")
        self.assertEqual(Payment.objects.get().kind, "draft")

    def test_dates_between(self):
        draft = AutoDraft(frequency="weekly", next_on=date(2026, 10, 2))
        self.assertEqual(draft.dates_between(date(2026, 10, 5), date(2026, 10, 20)),
                         [date(2026, 10, 9), date(2026, 10, 16)])


class PayrollTests(FinanceTestCase):
    def paycheck_data(self, **extra):
        return {"person": self.staff.pk, "period_start": "2026-09-28", "period_end": "2026-10-04",
                "pay_date": "2026-10-09", "quantity": "5", **extra}

    def test_paycheck_uses_pay_rate_and_needs_one(self):
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data())
        self.assertEqual(response.status_code, 400)
        self.assertIn("rate", response.data)
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("350"))
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data())
        self.assertEqual((response.data["rate"], response.data["wages"]), ("350.00", "1750.00"))

    def test_labels_are_null_when_nothing_is_linked(self):
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("200"))
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data())
        self.assertIsNone(response.data["payment_method_label"])
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data(payment_method=self.card.pk, pay_date="2026-10-16"))
        self.assertEqual(response.data["payment_method_label"], str(self.card))
        invoice = self.client.post("/api/finance/invoices/", {"vendor": "Grip Co", "amount": "50.00"})
        self.assertIsNone(invoice.data["payment_method_label"])
        self.assertIsNone(invoice.data["budget_line_label"])

    def test_checks_list_by_month(self):
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("100"))
        post = lambda **extra: self.client.post("/api/finance/paychecks/", self.paycheck_data(**extra))
        post(check_number="1001", pay_date="2026-10-09")
        post(check_number="1002", pay_date="2026-10-16")
        post(check_number="1003", pay_date="2026-11-06")
        post(pay_date="2026-10-23")  # Not a check (no number).

        months = self.client.get("/api/finance/paychecks/check-months/").data
        self.assertEqual(
            [(m["month"], m["count"], m["total"], m["unpaid"]) for m in months],
            [("2026-11", 1, "500.00", 1), ("2026-10", 2, "1000.00", 2)],
        )
        october = self.client.get("/api/finance/paychecks/?checks=1&month=2026-10").data
        self.assertEqual(sorted(p["check_number"] for p in october), ["1001", "1002"])
        self.assertEqual(len(self.client.get("/api/finance/paychecks/?month=2026-10").data), 3)

    def test_printed_checks_get_numbered_and_numbers_are_unique(self):
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("200"))
        self.assertEqual(self.client.get("/api/finance/paychecks/next-check-number/").data["check_number"], "1001")
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data(check_number="1001"))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.client.get("/api/finance/paychecks/next-check-number/").data["check_number"], "1002")
        duplicate = self.client.post("/api/finance/paychecks/", self.paycheck_data(check_number="1001"))
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("check_number", duplicate.data)

        # Paying it records the check number on the Outgoing payment.
        self.client.post(f"/api/finance/paychecks/{response.data['id']}/pay/", {"paid_on": "2026-10-09"})
        payment = Payment.objects.get(paycheck_id=response.data["id"])
        self.assertEqual((payment.reference, payment.amount, payment.kind), ("Check 1001", Decimal("1000.00"), "payroll"))

    def test_receipts_are_reimbursed_and_marked_processed(self):
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("100"))
        tape, water = self.receipt(self.staff, "46.18"), self.receipt(self.staff, "23.40")
        response = self.client.post(
            "/api/finance/paychecks/", self.paycheck_data(receipts=[tape.pk, water.pk], adjustment="-10")
        )
        self.assertEqual(response.data["total"], "559.58")  # 500 + 69.58 - 10
        tape.refresh_from_db()
        self.assertEqual(tape.status, "processed")

        # Taking a receipt off sends it back to In process.
        self.client.patch(f"/api/finance/paychecks/{response.data['id']}/", {"receipts": [water.pk]})
        tape.refresh_from_db()
        self.assertEqual(tape.status, "in_process")

    def test_receipts_must_be_the_persons_and_unused(self):
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("100"))
        someone_elses = self.receipt(self.director)
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data(receipts=[someone_elses.pk]))
        self.assertEqual(response.status_code, 400)
        mine = self.receipt(self.staff)
        self.client.post("/api/finance/paychecks/", self.paycheck_data(receipts=[mine.pk]))
        response = self.client.post("/api/finance/paychecks/", self.paycheck_data(receipts=[mine.pk]))
        self.assertIn("already on another paycheck", str(response.data))

    def test_paying_records_payroll_and_locks_the_paycheck(self):
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("100"))
        paycheck_id = self.client.post("/api/finance/paychecks/", self.paycheck_data()).data["id"]
        self.client.post(f"/api/finance/paychecks/{paycheck_id}/pay/", {"paid_on": "2026-10-09"})
        payment = Payment.objects.get()
        self.assertEqual((payment.kind, payment.amount, payment.payee), ("payroll", Decimal("500.00"), "Jimmy D"))
        self.assertEqual(self.client.patch(f"/api/finance/paychecks/{paycheck_id}/", {"quantity": "9"}).status_code,
                         400)
        self.assertEqual(self.client.delete(f"/api/finance/paychecks/{paycheck_id}/").status_code, 400)

    def test_pay_table_and_person_page(self):
        self.client.put(f"/api/finance/payroll/{self.staff.pk}/rate/", {"unit": "hour", "rate": "42.50"})
        self.receipt(self.staff, "15.00")
        row = next(p for p in self.client.get("/api/finance/payroll/").data if p["id"] == self.staff.pk)
        self.assertEqual(row["pay_rate"]["rate"], "42.50")
        self.assertEqual(row["unreimbursed"], {"count": 1, "total": "15.00"})
        page = self.client.get(f"/api/finance/payroll/{self.staff.pk}/").data
        self.assertEqual(len(page["receipts"]), 1)
        self.assertEqual(page["paychecks"], [])


class OverviewAndCalendarTests(FinanceTestCase):
    def test_overview_totals(self):
        today = timezone.localdate()
        Invoice.objects.create(vendor="A", amount=Decimal("100"), due_on=today + timedelta(days=2))
        Invoice.objects.create(vendor="B", amount=Decimal("50"), due_on=today + timedelta(days=20))
        Invoice.objects.create(vendor="C", amount=Decimal("75"), due_on=today, archived=True)
        PayRate.objects.create(person=self.staff, unit="day", rate=Decimal("100"))
        Paycheck.objects.create(person=self.staff, period_start=today, period_end=today, pay_date=today,
                                quantity=2, rate=Decimal("100"))
        data = self.client.get("/api/finance/overview/").data
        self.assertEqual(data["due_this_week"], Decimal("100"))
        self.assertEqual(len(data["invoices_due"]), 2)
        self.assertEqual(data["next_payroll"]["total"], Decimal("200.00"))

    def test_calendar_items(self):
        Invoice.objects.create(vendor="A", amount=Decimal("100"), due_on=date(2026, 10, 15))
        AutoDraft.objects.create(payee="Insurer", amount=Decimal("300"), frequency="biweekly",
                                 next_on=date(2026, 10, 2))
        items = self.client.get("/api/finance/calendar/?start=2026-10-01&end=2026-10-31").data
        self.assertEqual([(str(i["date"]), i["kind"]) for i in items],
                         [("2026-10-02", "draft"), ("2026-10-15", "invoice"), ("2026-10-16", "draft"),
                          ("2026-10-30", "draft")])
        self.assertEqual(self.client.get("/api/finance/calendar/?start=2026-10-01&end=2027-10-01").status_code, 400)


class BudgetTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        from accounts.models import Department
        from shows.models import Show

        self.camera = Department.objects.create(name="Film Crew")
        self.food = Department.objects.create(name="Culinary")
        self.show = Show.objects.create(name="Island Run", description="x")
        self.other = Show.objects.create(name="Desert Run", description="y")
        self.rentals = BudgetLine.objects.create(
            show=self.show, department=self.camera, name="Camera rentals", amount=Decimal("5000")
        )
        self.catering = BudgetLine.objects.create(
            show=self.show, department=self.food, name="Catering", amount=Decimal("2000")
        )
        self.insurance = BudgetLine.objects.create(show=self.other, name="Insurance", amount=Decimal("900"))

    def test_staff_are_kept_out(self):
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.get("/api/finance/budget/").status_code, 403)

    def test_spent_and_remaining_come_from_payments(self):
        Payment.objects.create(paid_on=date.today(), payee="Rentals", amount=Decimal("1200"), budget_line=self.rentals)
        Payment.objects.create(paid_on=date.today(), payee="Rentals", amount=Decimal("300.50"), budget_line=self.rentals)
        line = self.client.get(f"/api/finance/budget/{self.rentals.pk}/").json()
        self.assertEqual(Decimal(line["spent"]), Decimal("1500.50"))
        self.assertEqual(Decimal(line["remaining"]), Decimal("3499.50"))
        self.assertEqual(line["payment_count"], 2)
        catering = self.client.get(f"/api/finance/budget/{self.catering.pk}/").json()
        self.assertEqual(Decimal(catering["spent"]), Decimal("0"))

    def test_filter_by_show_and_department(self):
        names = lambda query: [l["name"] for l in self.client.get(f"/api/finance/budget/{query}").json()]
        self.assertEqual(len(names("")), 3)
        self.assertEqual(names(f"?show={self.show.pk}"), ["Catering", "Camera rentals"])
        self.assertEqual(names(f"?department={self.food.pk}"), ["Catering"])
        self.assertEqual(names("?department=none"), ["Insurance"])
        self.assertEqual(self.client.get("/api/finance/budget/?show=abc").status_code, 400)

    def test_create_needs_a_show_and_name(self):
        response = self.client.post("/api/finance/budget/", {"name": "", "amount": "10"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("show", response.json())
        self.assertIn("name", response.json())
        response = self.client.post(
            "/api/finance/budget/", {"show": self.show.pk, "department": self.camera.pk, "name": "Lenses", "amount": "750"}
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["department_name"], "Film Crew")

    def test_paying_an_invoice_carries_its_budget_line(self):
        invoice = Invoice.objects.create(vendor="Sunbelt", amount=Decimal("400"), budget_line=self.rentals)
        self.client.post(f"/api/finance/invoices/{invoice.pk}/pay/")
        payment = Payment.objects.get(invoice=invoice)
        self.assertEqual(payment.budget_line, self.rentals)
        line = self.client.get(f"/api/finance/budget/{self.rentals.pk}/").json()
        self.assertEqual(Decimal(line["spent"]), Decimal("400"))

    def test_deleting_a_line_keeps_its_payments(self):
        payment = Payment.objects.create(paid_on=date.today(), payee="X", amount=Decimal("5"), budget_line=self.rentals)
        self.assertEqual(self.client.delete(f"/api/finance/budget/{self.rentals.pk}/").status_code, 204)
        payment.refresh_from_db()
        self.assertIsNone(payment.budget_line)

    def test_moving_a_paid_invoice_moves_its_payment(self):
        invoice = Invoice.objects.create(vendor="Sunbelt", amount=Decimal("400"), budget_line=self.rentals)
        self.client.post(f"/api/finance/invoices/{invoice.pk}/pay/")
        self.client.patch(f"/api/finance/invoices/{invoice.pk}/", {"budget_line": self.catering.pk})
        self.assertEqual(Payment.objects.get(invoice=invoice).budget_line, self.catering)

    def test_assigning_a_payment_to_a_line(self):
        payment = Payment.objects.create(paid_on=date.today(), payee="Payroll", amount=Decimal("80"), kind="payroll")
        response = self.client.patch(f"/api/finance/payments/{payment.pk}/", {"budget_line": self.catering.pk})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["budget_line_label"], "Island Run: Culinary, Catering")

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../../api";
import { useFetch } from "../../hooks/useFetch";
import type { Paycheck, PayUnit, ProductionSettings } from "../../types";
import { money, shortDate } from "./shared";
import "./check.css";

const ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

function underThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rest >= 20)
    parts.push(
      TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ""),
    );
  else if (rest) parts.push(ONES[rest]);
  return parts.join(" ");
}

/** 1234.5 → "One thousand two hundred thirty-four and 50/100", as written on a check. */
export function amountInWords(value: string | number) {
  const cents = Math.round(Math.abs(Number(value)) * 100);
  let dollars = Math.floor(cents / 100);
  const groups: string[] = [];
  for (const scale of ["", " thousand", " million", " billion"]) {
    const chunk = dollars % 1000;
    if (chunk) groups.unshift(underThousand(chunk) + scale);
    dollars = Math.floor(dollars / 1000);
    if (!dollars) break;
  }
  const words = groups.join(" ") || "zero";
  return `${words[0].toUpperCase()}${words.slice(1)} and ${String(cents % 100).padStart(2, "0")}/100`;
}

const UNIT_WORDS: Record<PayUnit, [string, string]> = {
  day: ["day", "days"],
  hour: ["hour", "hours"],
  week: ["week", "weeks"],
};

/** A payroll check on one letter (8½ × 11 in) sheet: the check, then an employee stub and a company stub. */
export function PaycheckPrintPage() {
  const { id } = useParams();
  const paycheck = useFetch<Paycheck>(`/finance/paychecks/${id}/`);
  const production = useFetch<ProductionSettings>("/production/");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (paycheck.loading && !paycheck.data)
    return <p className="loading">Loading check…</p>;
  if (!paycheck.data) {
    return (
      <section>
        <h1>Paycheck not found</h1>
        <Link to="/finance/payroll">Back to Payroll</Link>
      </section>
    );
  }
  const check = paycheck.data;
  const payer = production.data?.name || "K-Net Production";
  const period = `${shortDate(check.period_start, true)} – ${shortDate(check.period_end, true)}`;
  const memo = `Pay for ${shortDate(check.period_start)} – ${shortDate(check.period_end)}`;
  const negative = Number(check.total) <= 0;

  const assignNumber = async () => {
    setSaving(true);
    setError("");
    try {
      const { check_number } = await api<{ check_number: string }>(
        "/finance/paychecks/next-check-number/",
      );
      await api(`/finance/paychecks/${check.id}/`, {
        method: "PATCH",
        body: JSON.stringify({ check_number }),
      });
      paycheck.reload();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Couldn’t give this check a number.",
      );
    }
    setSaving(false);
  };

  const stub = (copy: string) => (
    <section className="check-stub" aria-label={copy}>
      <header className="check-stub__header">
        <strong>{payer}</strong>
        <span>{copy}</span>
        <span>
          Check{" "}
          {check.check_number ? `No. ${check.check_number}` : "(no number)"}
        </span>
      </header>
      <dl className="check-stub__facts">
        <div>
          <dt>Employee</dt>
          <dd>{check.person_name}</dd>
        </div>
        <div>
          <dt>Pay period</dt>
          <dd>{period}</dd>
        </div>
        <div>
          <dt>Pay date</dt>
          <dd>{shortDate(check.pay_date, true)}</dd>
        </div>
        <div>
          <dt>Paid from</dt>
          <dd>{check.payment_method_label ?? "—"}</dd>
        </div>
      </dl>
      <table className="check-stub__lines">
        <thead>
          <tr>
            <th>Description</th>
            <th className="check-num">Quantity</th>
            <th className="check-num">Rate</th>
            <th className="check-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Wages</td>
            <td className="check-num">
              {Number(check.quantity)}{" "}
              {UNIT_WORDS[check.unit][Number(check.quantity) === 1 ? 0 : 1]}
            </td>
            <td className="check-num">{money(check.rate)}</td>
            <td className="check-num">{money(check.wages)}</td>
          </tr>
          {Number(check.adjustment) !== 0 && (
            <tr>
              <td>
                {Number(check.adjustment) > 0
                  ? "Bonus / adjustment"
                  : "Deduction"}
              </td>
              <td />
              <td />
              <td className="check-num">{money(check.adjustment)}</td>
            </tr>
          )}
          {check.receipt_details.map((receipt) => (
            <tr key={receipt.id}>
              <td>
                Reimbursement: {receipt.title}
                {receipt.vendor ? ` (${receipt.vendor})` : ""}
              </td>
              <td />
              <td />
              <td className="check-num">{money(receipt.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={3}>Net pay</th>
            <td className="check-num">
              <strong>{money(check.total)}</strong>
            </td>
          </tr>
        </tfoot>
      </table>
      {check.notes && <p className="check-stub__notes">Notes: {check.notes}</p>}
    </section>
  );

  return (
    <div className="check-print">
      <div className="check-toolbar no-print">
        <Link to={`/finance/payroll/${check.person}`}>
          ← {check.person_name}
        </Link>
        <div className="check-toolbar__buttons">
          {!check.check_number && (
            <button
              type="button"
              className="button button--secondary"
              onClick={assignNumber}
              disabled={saving}
            >
              {saving ? "Numbering…" : "Give it the next check number"}
            </button>
          )}
          <button
            type="button"
            className="button"
            onClick={() => window.print()}
            disabled={negative}
          >
            Print check
          </button>
        </div>
        <p className="muted check-toolbar__hint">
          Prints on one 8½ × 11 in sheet: the check on top, then an employee
          stub and a company stub. In the print dialog, choose Letter paper and
          turn off headers and footers.
        </p>
        {check.status === "paid" && (
          <p className="notice">
            This paycheck was marked paid on {shortDate(check.paid_on, true)}.
          </p>
        )}
        {negative && (
          <p className="form__error" role="alert">
            This paycheck’s total is {money(check.total)}, so there’s no check
            to print.
          </p>
        )}
        {error && (
          <p className="form__error" role="alert">
            {error}
          </p>
        )}
      </div>

      <p className="check-preview-label no-print">
        Below is a preview of the check. It prints exactly as shown.
      </p>
      <article className="check-sheet">
        <section className="check" aria-label="Check">
          <div className="check__top">
            <div className="check__payer">
              <strong>{payer}</strong>
              {production.data?.location_name && (
                <span>{production.data.location_name}</span>
              )}
            </div>
            <div className="check__number">
              {check.check_number ? `No. ${check.check_number}` : "No. ______"}
            </div>
          </div>
          <div className="check__date">
            <span>Date</span>
            <strong>{shortDate(check.pay_date, true)}</strong>
          </div>
          <div className="check__payee-row">
            <span className="check__label">Pay to the order of</span>
            <strong className="check__payee">{check.person_name}</strong>
            <span className="check__amount">{money(check.total)}</span>
          </div>
          <div className="check__words">
            <span>{amountInWords(check.total)}</span>
            <span className="check__dollars">Dollars</span>
          </div>
          {check.payment_method_label && (
            <p className="check__bank">{check.payment_method_label}</p>
          )}
          <div className="check__bottom">
            <div className="check__memo">
              <span className="check__label">Memo</span>
              <span>{memo}</span>
            </div>
            <div className="check__signature">
              <span className="check__label">Authorized signature</span>
            </div>
          </div>
        </section>
        {stub("Employee copy")}
        {stub("Company copy")}
        {/* Cut marks on the two perforation lines (3.5 in and 7.25 in down). */}
        <span className="check-cut check-cut--first" aria-hidden="true">
          {"✂︎"}
        </span>
        <span className="check-cut check-cut--second" aria-hidden="true">
          {"✂︎"}
        </span>
      </article>
    </div>
  );
}

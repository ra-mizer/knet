import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useFetch } from "../../hooks/useFetch";
import type { Paycheck, PayrollPerson } from "../../types";
import { SortHeader, useSort } from "../../components/sorting";
import { NavIcon } from "../../components/NavIcon";
import { DraftCheckDialog } from "./PayrollPage";
import { money, shortDate, Stat, todayIso } from "./shared";
import "./finance.css";
import "./payroll-checks.css";

interface CheckMonth {
  /** "YYYY-MM" */
  month: string;
  count: number;
  total: string;
  unpaid: number;
}

type SortKey = "number" | "pay_date" | "payee" | "from" | "amount" | "status";

const monthName = (month: string, style: "long" | "short" = "long") =>
  new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", {
    month: style,
    year: "numeric",
  });

/** Payroll checks (paychecks with a check number), a month at a time, with every month in a sidebar. */
export function PayrollChecksPage() {
  const thisMonth = todayIso().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const months = useFetch<CheckMonth[]>("/finance/paychecks/check-months/");
  const checks = useFetch<Paycheck[]>(
    `/finance/paychecks/?checks=1&month=${month}`,
  );
  const people = useFetch<PayrollPerson[]>("/finance/payroll/");
  const [drafting, setDrafting] = useState(false);

  // Sidebar: year filter, unpaid-only filter, and newest/oldest order.
  const [year, setYear] = useState("");
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [oldestFirst, setOldestFirst] = useState(false);

  // Main list: search and column sort.
  const [search, setSearch] = useState("");
  const sort = useSort<SortKey>("number");

  const allMonths = useMemo(() => {
    const rows = months.data ?? [];
    // This month is always listed, even before it has any checks.
    return rows.some((row) => row.month === thisMonth)
      ? rows
      : [{ month: thisMonth, count: 0, total: "0.00", unpaid: 0 }, ...rows];
  }, [months.data, thisMonth]);
  const years = [...new Set(allMonths.map((row) => row.month.slice(0, 4)))]
    .sort()
    .reverse();
  const sidebarMonths = allMonths
    .filter(
      (row) =>
        (!year || row.month.startsWith(year)) &&
        (!unpaidOnly || row.unpaid > 0),
    )
    .sort((a, b) =>
      oldestFirst
        ? a.month.localeCompare(b.month)
        : b.month.localeCompare(a.month),
    );

  const query = search.trim().toLowerCase();
  const visible = sort.apply(
    (checks.data ?? []).filter(
      (check) =>
        !query ||
        `${check.check_number} ${check.person_name} ${check.payment_method_label ?? ""}`
          .toLowerCase()
          .includes(query),
    ),
    (check, key) =>
      ({
        number: Number(check.check_number) || check.check_number,
        pay_date: check.pay_date,
        payee: check.person_name,
        from: check.payment_method_label,
        amount: Number(check.total),
        status: check.status,
      })[key],
  );
  const selected = allMonths.find((row) => row.month === month);
  const total = visible.reduce((sum, check) => sum + Number(check.total), 0);
  const unpaid = visible.filter((check) => check.status === "scheduled");

  return (
    <section className="finance payroll-checks">
      <p className="breadcrumb no-print">
        <Link to="/finance/payroll">← Payroll</Link>
      </p>
      <div className="page-header">
        <div>
          <h1>
            <NavIcon name="wallet" />
            Payroll checks
          </h1>
          <p className="subtitle">
            Every printed payroll check, a month at a time (by pay date)
          </p>
        </div>
        <div className="fin-header-buttons no-print">
          <button
            type="button"
            className="button button--secondary"
            onClick={() => window.print()}
          >
            Print list
          </button>
          <button
            type="button"
            className="button"
            onClick={() => setDrafting(true)}
            disabled={!people.data}
          >
            + Draft check
          </button>
        </div>
      </div>

      <div className="checks-layout">
        <aside className="checks-sidebar tile no-print" aria-label="Months">
          <h2>Months</h2>
          <div className="checks-sidebar__filters">
            <label className="form__field">
              <span>Year</span>
              <select
                value={year}
                onChange={(event) => setYear(event.target.value)}
              >
                <option value="">All years</option>
                {years.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="form__field">
              <span>Order</span>
              <select
                value={oldestFirst ? "oldest" : "newest"}
                onChange={(event) =>
                  setOldestFirst(event.target.value === "oldest")
                }
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </label>
            <label className="form__check">
              <input
                type="checkbox"
                checked={unpaidOnly}
                onChange={(event) => setUnpaidOnly(event.target.checked)}
              />
              <span>Only months with unpaid checks</span>
            </label>
          </div>

          {months.loading && !months.data ? (
            <p className="loading">Loading…</p>
          ) : sidebarMonths.length === 0 ? (
            <p className="muted">No months match.</p>
          ) : (
            <ul className="checks-months">
              {sidebarMonths.map((row) => (
                <li key={row.month}>
                  <button
                    type="button"
                    className={
                      row.month === month
                        ? "checks-month is-active"
                        : "checks-month"
                    }
                    aria-current={row.month === month ? "true" : undefined}
                    onClick={() => setMonth(row.month)}
                  >
                    <span className="checks-month__name">
                      {monthName(row.month)}
                      {row.month === thisMonth && (
                        <span className="checks-month__now"> · This month</span>
                      )}
                    </span>
                    <span className="checks-month__meta">
                      {row.count} check{row.count === 1 ? "" : "s"} ·{" "}
                      {money(row.total)}
                      {row.unpaid > 0 && (
                        <span className="checks-month__unpaid">
                          {" "}
                          · {row.unpaid} unpaid
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="checks-main">
          <h2 className="checks-main__title">{monthName(month)}</h2>
          <dl className="fin-stats">
            <Stat label="Checks" value={selected?.count ?? 0} />
            <Stat label="Total" value={money(selected?.total ?? 0)} />
            <Stat
              label="Unpaid"
              value={selected?.unpaid ?? 0}
              note={
                selected?.unpaid ? "Scheduled, not yet marked paid" : "All paid"
              }
              alert={!!selected?.unpaid}
            />
          </dl>

          <div className="fin-toolbar no-print">
            <label className="form__field fin-search">
              <span className="visually-hidden">Search checks</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Check number, payee or account…"
              />
            </label>
          </div>

          <div className="tile">
            {checks.loading && !checks.data ? (
              <p className="loading">Loading checks…</p>
            ) : checks.error && !checks.data ? (
              <p className="form__error">Couldn’t load the checks.</p>
            ) : visible.length === 0 ? (
              <p className="muted">
                {query
                  ? "No checks match that search."
                  : `No payroll checks for ${monthName(month)}. Use Draft check to make one.`}
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table fin-table">
                  <thead>
                    <tr>
                      <SortHeader sort={sort} column="number">
                        Check no.
                      </SortHeader>
                      <SortHeader sort={sort} column="pay_date">
                        Pay date
                      </SortHeader>
                      <SortHeader sort={sort} column="payee">
                        Payee
                      </SortHeader>
                      <SortHeader sort={sort} column="from">
                        Paid from
                      </SortHeader>
                      <SortHeader
                        sort={sort}
                        column="amount"
                        className="fin-num"
                      >
                        Amount
                      </SortHeader>
                      <SortHeader sort={sort} column="status">
                        Status
                      </SortHeader>
                      <th className="no-print">
                        <span className="visually-hidden">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((check) => (
                      <tr key={check.id}>
                        <td data-label="Check no.">
                          <strong>{check.check_number}</strong>
                        </td>
                        <td data-label="Pay date">
                          {shortDate(check.pay_date, true)}
                        </td>
                        <td data-label="Payee">
                          <Link to={`/finance/payroll/${check.person}`}>
                            {check.person_name}
                          </Link>
                          <span className="fin-sub">
                            Pay for {shortDate(check.period_start)} –{" "}
                            {shortDate(check.period_end)}
                          </span>
                        </td>
                        <td data-label="Paid from">
                          {check.payment_method_label ?? (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td data-label="Amount" className="fin-num">
                          <strong>{money(check.total)}</strong>
                        </td>
                        <td data-label="Status">
                          <span
                            className={`fin-badge fin-badge--${check.status}`}
                          >
                            {check.status === "paid"
                              ? `Paid ${shortDate(check.paid_on)}`
                              : "Unpaid"}
                          </span>
                        </td>
                        <td className="fin-actions no-print">
                          <Link
                            className="text-button"
                            to={`/finance/payroll/checks/${check.id}`}
                          >
                            View / print
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {visible.length > 1 && (
                    <tfoot>
                      <tr>
                        <th colSpan={4}>
                          {visible.length} checks
                          {unpaid.length ? ` · ${unpaid.length} unpaid` : ""}
                        </th>
                        <td className="fin-num">
                          <strong>{money(total)}</strong>
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {drafting && people.data && (
        <DraftCheckDialog
          people={people.data}
          onClose={() => setDrafting(false)}
        />
      )}
    </section>
  );
}

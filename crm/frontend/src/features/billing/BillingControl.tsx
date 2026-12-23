import "./visits.css";

export type Receipt = {
  amount: number; units: number | null; plan_id: string | null; payment_id: string; refunded: boolean;
};
export type BillingState = {name: string; balance: number; active: boolean; last: Receipt | null};
export type Control = { states: Record<string, BillingState>; balances: Record<string, number>; today: string };
export type VisitEvent = {
  kind: "payment" | "refund" | "adjustment_increase" | "adjustment_decrease" | "visit";
  amount?: number; units?: number; source?: string; payment?: string; at: string;
};

export function lessons(n: number) {
  const many = n % 10 === 0 || n % 10 >= 5 || (n % 100 >= 11 && n % 100 <= 14);
  return n + (many ? " занять" : " заняття");
}

export function Balance({value}: {value?: number | null}) {
  if (value == null) return <>—</>;
  const tone = value < 0 ? "debt" : value === 0 ? "empty" : value === 1 ? "last" : "ok";
  return <span className={"visitBadge " + tone}>{value < 0 ? "Борг · " + lessons(-value)
    : value === 0 ? "0 занять · Потрібна оплата"
    : value === 1 ? "Останнє заняття" : "Доступно " + lessons(value)}</span>;
}

export function paidText(last: Receipt | null | undefined, money: (value: number) => string) {
  if (!last) return "—";
  return money(last.amount / 100) + (last.units == null ? "" : " · " + lessons(last.units))
    + (last.refunded ? " · Є повернення" : "");
}

export function tariffTitle(name: string) {
  return name.replace(/\s*[/·–-]?\s*\d+\s*(?:днів|дні|день|дн\.?)\s*$/iu, "").trim() || name;
}

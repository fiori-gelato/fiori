"use client";

import { useId, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  Trash2,
} from "lucide-react";
import { useVault } from "../VaultProvider";
import { Card, Chip, Empty, Field, SectionTitle } from "../ui";
import { followUpBuckets } from "@/lib/os/calc";
import { dateLabel, today, uid } from "@/lib/os/format";
import {
  FOLLOW_UP_LABEL,
  type FollowUp,
  type FollowUpStatus,
} from "@/lib/os/types";

const STATUSES: FollowUpStatus[] = ["open", "waiting", "done"];

/** How many days from today, for the line under a due date. */
function daysFrom(due: string): number {
  const a = new Date(`${today()}T00:00:00`).getTime();
  const b = new Date(`${due}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

function dueWording(due?: string): string {
  if (!due) return "No date";
  const d = daysFrom(due);
  if (d < -1) return `${dateLabel(due)} · ${-d} days late`;
  if (d === -1) return `${dateLabel(due)} · a day late`;
  if (d === 0) return `${dateLabel(due)} · today`;
  if (d === 1) return `${dateLabel(due)} · tomorrow`;
  if (d <= 6) return `${dateLabel(due)} · in ${d} days`;
  return dateLabel(due);
}

/**
 * To-do & follow-ups.
 *
 * The planner holds dated work of your own. This holds what is owed between
 * you and someone else, which has a state the planner has no room for: a
 * thing can be sitting with them rather than with you, and that is the
 * difference between chasing it and doing it.
 */
export default function FollowUps() {
  const { vault, update } = useVault();
  const [title, setTitle] = useState("");
  const [withWhom, setWithWhom] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [showDone, setShowDone] = useState(false);
  const whoListId = useId();
  if (!vault) return null;
  const v = vault;

  const b = followUpBuckets(v, today());

  /* Everyone already written down, so a name is typed once. Customers and
     suppliers count: a follow-up is usually with one of them. */
  const whoKnown = [
    ...new Set([
      ...v.followUps.map((f) => f.withWhom?.trim()).filter(Boolean),
      ...v.customers.map((c) => c.name),
      ...v.suppliers.map((s) => s.name),
    ]),
  ].sort((a, c) => (a as string).localeCompare(c as string)) as string[];

  function add() {
    const t = title.trim();
    if (!t) return;
    update((d) =>
      d.followUps.unshift({
        id: uid("fu_"),
        title: t,
        withWhom: withWhom.trim() || undefined,
        dueOn: dueOn || undefined,
        status: "open",
        createdAt: today(),
      })
    );
    setTitle("");
    setWithWhom("");
    setDueOn("");
  }

  const groups: [string, FollowUp[], string | undefined][] = [
    ["Overdue", b.overdue, "danger"],
    ["This week", b.dueSoon, "caramel"],
    ["Later", b.later, undefined],
    ["No date", b.undated, undefined],
  ];

  return (
    <div className="os-stack">
      <datalist id={whoListId}>
        {whoKnown.map((w) => (
          <option key={w} value={w} />
        ))}
      </datalist>

      {/* Adding one is a line at the top rather than a dialogue, because
          these get written down mid-conversation. */}
      <Card pad>
        <div className="os-row">
          <Field label="What needs doing">
            <input
              className="os-input"
              value={title}
              placeholder="Send the stockist a price list"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") add();
              }}
            />
          </Field>
          <Field label="Who it's with">
            <input
              className="os-input"
              list={whoListId}
              value={withWhom}
              placeholder="Giovanni's Deli"
              onChange={(e) => setWithWhom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") add();
              }}
            />
          </Field>
          <Field label="Due">
            <input
              className="os-input"
              type="date"
              value={dueOn}
              onChange={(e) => setDueOn(e.target.value)}
            />
          </Field>
          <span className="os-shrink">
            <button className="os-btn" onClick={add} disabled={!title.trim()}>
              <Plus size={15} /> Add
            </button>
          </span>
        </div>
      </Card>

      {v.followUps.length === 0 ? (
        <Empty
          title="Nothing on the list"
          body="Anything you owe someone, or they owe you — a price list to send, a quote to chase, a sample that went out. Give it a date and it turns up on the dashboard before it goes late."
        />
      ) : (
        <>
          {groups.map(([label, items, tone]) =>
            items.length ? (
              <div key={label}>
                <SectionTitle>
                  {label} ({items.length})
                </SectionTitle>
                <div className="os-stack" style={{ gap: 10 }}>
                  {items.map((f) => (
                    <Row key={f.id} item={f} tone={tone} whoListId={whoListId} />
                  ))}
                </div>
              </div>
            ) : null
          )}

          {b.done.length > 0 && (
            <div>
              <button
                className="os-btn os-btn--ghost os-btn--sm"
                onClick={() => setShowDone(!showDone)}
                style={{ marginTop: 6 }}
              >
                {showDone ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                Done ({b.done.length})
              </button>
              {showDone && (
                <div className="os-stack" style={{ gap: 10, marginTop: 10 }}>
                  {b.done.map((f) => (
                    <Row key={f.id} item={f} whoListId={whoListId} />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Row({
  item,
  tone,
  whoListId,
}: {
  item: FollowUp;
  tone?: string;
  whoListId: string;
}) {
  const { update } = useVault();
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const set = (fn: (f: FollowUp) => void) =>
    update((d) => {
      const f = d.followUps.find((x) => x.id === item.id);
      if (f) fn(f);
    });

  const done = item.status === "done";

  return (
    <Card>
      <div className="os-flex" style={{ gap: 10 }}>
        <button
          className={`os-tick${done ? " is-done" : ""}`}
          aria-label={done ? "Mark as not done" : "Mark as done"}
          aria-pressed={done}
          onClick={() =>
            set((f) => {
              if (f.status === "done") {
                f.status = "open";
                f.doneAt = undefined;
              } else {
                f.status = "done";
                f.doneAt = today();
              }
            })
          }
        >
          {done && <Check size={13} />}
        </button>

        <input
          className="os-input os-input--bare"
          value={item.title}
          style={{
            flex: "1 1 220px",
            textDecoration: done ? "line-through" : undefined,
            opacity: done ? 0.6 : 1,
          }}
          onChange={(e) => set((f) => void (f.title = e.target.value))}
        />

        {item.withWhom && <Chip>{item.withWhom}</Chip>}
        {item.status === "waiting" && !done && (
          <Chip tone="caramel">{FOLLOW_UP_LABEL.waiting}</Chip>
        )}
        <span
          className="os-small"
          style={{
            color:
              tone === "danger"
                ? "var(--os-danger)"
                : tone === "caramel"
                  ? "var(--os-caramel)"
                  : "var(--os-muted)",
          }}
        >
          <CalendarClock size={12} style={{ verticalAlign: "-2px" }} />{" "}
          {dueWording(item.dueOn)}
        </span>

        {item.link && (
          <a
            className="os-btn os-btn--ghost os-btn--sm"
            href={item.link}
            target="_blank"
            rel="noreferrer noopener"
          >
            <ExternalLink size={13} /> Open
          </a>
        )}
        <button
          className="os-btn os-btn--ghost os-btn--sm os-right"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Details
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 12 }}>
          <div className="os-row">
            <Field label="Who it's with">
              <input
                className="os-input"
                list={whoListId}
                value={item.withWhom ?? ""}
                placeholder="Person or company"
                onChange={(e) =>
                  set((f) => void (f.withWhom = e.target.value || undefined))
                }
              />
            </Field>
            <Field label="Due">
              <input
                className="os-input"
                type="date"
                value={item.dueOn ?? ""}
                onChange={(e) => set((f) => void (f.dueOn = e.target.value || undefined))}
              />
            </Field>
            <Field label="Status">
              <select
                className="os-select"
                value={item.status}
                onChange={(e) =>
                  set((f) => {
                    f.status = e.target.value as FollowUpStatus;
                    f.doneAt = f.status === "done" ? today() : undefined;
                  })
                }
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {FOLLOW_UP_LABEL[s]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Link (optional)">
            <input
              className="os-input"
              type="url"
              inputMode="url"
              value={item.link ?? ""}
              placeholder="https://mail.google.com/…"
              onChange={(e) => set((f) => void (f.link = e.target.value || undefined))}
            />
          </Field>
          <Field label="Notes (optional)">
            <textarea
              className="os-textarea"
              value={item.notes ?? ""}
              onChange={(e) => set((f) => void (f.notes = e.target.value || undefined))}
            />
          </Field>
          <div className="os-flex">
            <span className="os-small os-muted">
              Added {dateLabel(item.createdAt)}
              {item.doneAt ? ` · done ${dateLabel(item.doneAt)}` : ""}
            </span>
            {!confirmDelete ? (
              <button
                className="os-btn os-btn--ghost os-btn--sm os-right"
                aria-label="Delete follow-up"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={13} />
              </button>
            ) : (
              <span className="os-flex os-right">
                <span className="os-small">Remove it?</span>
                <button
                  className="os-btn os-btn--ghost os-btn--sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  Keep
                </button>
                <button
                  className="os-btn os-btn--danger os-btn--sm"
                  onClick={() =>
                    update((d) => void (d.followUps = d.followUps.filter((x) => x.id !== item.id)))
                  }
                >
                  Delete
                </button>
              </span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

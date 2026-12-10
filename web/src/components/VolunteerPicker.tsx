import { useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { PersonRef, Volunteer } from "../types";
import PickerPopover from "./PickerPopover";
import "../ui/Chip.css";
import "./VolunteerPicker.css";

type Mode = "volunteer" | "custom";

// VolunteerPicker is the one way an Organiser or Rota Editor picks a person:
// somebody on the roster, or somebody who is not (issue #353).
//
// The two are a switch, Volunteer | Someone else, because somebody looking for
// the second never found it as the last row of a roster search (#336). Volunteer
// searches the roster and nothing else. Someone else is a plain name field:
// whatever is typed is the answer, and the custom entries used recently are
// offered under it so the same group is written the same way each time. It
// always says what will be saved, so adding a new name is never a row to find.
//
// It says who, and nothing else. Which Role they take, and how the chosen
// person is drawn beside it, differ between the screens that use it, so each
// keeps its own.
export default function VolunteerPicker({
  id,
  label,
  volunteers,
  volunteersError,
  customEntries = null,
  value,
  onChange,
  allowCustom = true,
  placeholder,
  className,
}: {
  id?: string;
  // The accessible name, for a caller with no visible label of its own. One
  // with a <label htmlFor> passes id instead.
  label?: string;
  // null while the roster is loading, or when it failed. Already filtered to
  // the people this screen may offer.
  volunteers: Volunteer[] | null;
  volunteersError: string | null;
  // The custom entries used recently, A–Z, or null while they load or when
  // they failed — Someone else then offers none and still takes any name.
  customEntries?: string[] | null;
  value: PersonRef | null;
  onChange: (person: PersonRef | null) => void;
  // Off where only somebody on the roster is an answer: no switch, and no
  // Someone else.
  allowCustom?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const ownId = useId();
  const inputId = id ?? ownId;
  const listId = `${inputId}-list`;
  const fieldRef = useRef<HTMLDivElement>(null);

  // Which side was last chosen. Only consulted while nothing is picked: a pick
  // says which side it is on by itself.
  const [chosenMode, setChosenMode] = useState<Mode>(
    value && "custom" in value ? "custom" : "volunteer",
  );
  // What has been typed since the last pick, or null to show the pick itself.
  // Holding it this way lets a caller clear the field by setting value to null.
  const [typed, setTyped] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const rosterFailed = volunteersError !== null;
  const loading = volunteers === null && !rosterFailed;
  // A roster that failed leaves only Someone else to pick from.
  const mode: Mode = !allowCustom
    ? "volunteer"
    : value
      ? "custom" in value
        ? "custom"
        : "volunteer"
      : rosterFailed
        ? "custom"
        : chosenMode;

  const pickedCustom = value && "custom" in value ? value.custom : null;
  // Someone else's field shows what was typed for as long as it is what was
  // reported — trailing space and all — and the pick itself otherwise.
  const customText =
    typed !== null && (typed.trim() || null) === pickedCustom
      ? typed
      : (pickedCustom ?? "");
  const shown =
    mode === "custom" ? customText : (typed ?? nameOf(value, volunteers));
  const query = shown.trim();

  // Volunteer: active first, then the inactive, each by name. The inactive are
  // listed rather than hidden: being inactive stops the allocator choosing
  // somebody, not a person picking them (ADR 0010).
  const matches =
    mode === "volunteer"
      ? (volunteers ?? [])
          .filter((v) => v.fullName.toLowerCase().includes(query.toLowerCase()))
          .sort(
            (a, b) =>
              Number(b.active) - Number(a.active) ||
              a.fullName.localeCompare(b.fullName),
          )
      : [];
  // Someone else: the recent entries that contain what is typed, kept A–Z.
  const suggestions =
    mode === "custom"
      ? (customEntries ?? []).filter((name) =>
          name.toLowerCase().includes(query.toLowerCase()),
        )
      : [];
  const rowCount = mode === "volunteer" ? matches.length : suggestions.length;
  // Typing a volunteer's own name under Someone else is worth a nudge, never
  // a refusal (ADR 0010).
  const rosterMatch =
    mode === "custom" && query !== ""
      ? volunteers?.find(
          (v) => v.fullName.toLowerCase() === query.toLowerCase(),
        )
      : undefined;

  function pickVolunteer(volunteerId: string) {
    setTyped(null);
    setOpen(false);
    setActive(-1);
    setChosenMode("volunteer");
    onChange({ volunteerId });
  }

  function pickCustom(name: string) {
    setTyped(null);
    setOpen(false);
    setActive(-1);
    onChange({ custom: name });
  }

  // Switching keeps what was typed, so a search on the wrong side is not lost.
  function switchTo(next: Mode) {
    if (next === mode) return;
    const carried = shown;
    setChosenMode(next);
    setActive(-1);
    if (next === "custom") {
      setTyped(carried);
      onChange(carried.trim() ? { custom: carried.trim() } : null);
    } else {
      setTyped(carried);
      onChange(null);
    }
  }

  function move(to: number) {
    setOpen(true);
    setActive(to);
    document
      .getElementById(`${listId}-${to}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rowCount > 0) move(Math.min(active + 1, rowCount - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rowCount > 0) move(Math.max(active - 1, 0));
    } else if (e.key === "Enter") {
      // Picking, not submitting the form the picker sits in. Under Someone
      // else with no row chosen, what is typed is already the answer, so Enter
      // is left to submit.
      if (open && active >= 0 && active < rowCount) {
        e.preventDefault();
        if (mode === "volunteer") pickVolunteer(matches[active].id);
        else pickCustom(suggestions[active]);
      }
    } else if (e.key === "Escape" && open) {
      // Closes the list, not the dialog or popover around it.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }

  // What Someone else will save, said under the field once the list is shut
  // and at the top of the list while it is open.
  let status: ReactNode = null;
  if (mode === "custom") {
    if (rosterMatch) {
      status = (
        <p className="volunteer-picker-status volunteer-picker-status--warn">
          {rosterMatch.fullName} is on the roster.{" "}
          <button
            type="button"
            className="volunteer-picker-link"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pickVolunteer(rosterMatch.id)}
          >
            Use the volunteer instead
          </button>
        </p>
      );
    } else if (query !== "" && customEntries?.includes(query)) {
      status = <p className="volunteer-picker-status">✓ Used recently.</p>;
    } else if (query !== "") {
      status = (
        <p className="volunteer-picker-status volunteer-picker-status--new">
          ＋ “{query}” will be added as a new name.
        </p>
      );
    }
  }

  let popup: ReactNode = null;
  if (open && mode === "volunteer") {
    let hint: ReactNode = null;
    if (loading) hint = "Loading the roster…";
    else if (volunteers !== null && query !== "" && matches.length === 0)
      hint = `Nobody on the roster matches “${query}”.`;
    if (matches.length > 0 || hint !== null) {
      popup = (
        <>
          {hint && <p className="volunteer-picker-hint">{hint}</p>}
          {allowCustom && !loading && matches.length === 0 && query !== "" && (
            <button
              type="button"
              className="volunteer-picker-crossover"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => switchTo("custom")}
            >
              Use “{query}” as someone else →
            </button>
          )}
          {/* Kept when empty, hidden, since the field's aria-controls names it. */}
          <ul
            id={listId}
            className="volunteer-picker-list"
            role="listbox"
            hidden={matches.length === 0}
          >
            {matches.map((v, i) => (
              <li
                key={v.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="volunteer-picker-option"
                // Keeps the focus in the field, so the press is not a blur.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pickVolunteer(v.id)}
              >
                <Highlighted text={v.fullName} query={query} />
                {!v.active && (
                  <span className="volunteer-picker-note"> · not active</span>
                )}
              </li>
            ))}
          </ul>
        </>
      );
    }
  } else if (open && mode === "custom") {
    popup = (
      <div className="volunteer-picker-body">
        {status ?? (
          <p className="volunteer-picker-hint">
            Type a new name
            {customEntries && customEntries.length > 0
              ? ", or pick one used recently."
              : "."}
          </p>
        )}
        {customEntries && customEntries.length > 0 && (
          <>
            <p className="volunteer-picker-heading" id={`${listId}-heading`}>
              Used recently
            </p>
            {suggestions.length > 0 ? (
              <ul
                id={listId}
                className="volunteer-picker-suggestions"
                role="listbox"
                aria-labelledby={`${listId}-heading`}
              >
                {suggestions.map((name, i) => (
                  <li
                    key={name}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={[
                      "chip chip--tag volunteer-picker-suggestion",
                      i === active ? "active" : "",
                      name === pickedCustom ? "selected" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pickCustom(name)}
                  >
                    <Highlighted text={name} query={query} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="volunteer-picker-hint">None match “{query}”.</p>
            )}
          </>
        )}
      </div>
    );
  }

  const expanded = popup !== null;
  const custom = mode === "custom";

  return (
    <div className={["volunteer-picker", className].filter(Boolean).join(" ")}>
      {allowCustom && (
        <div
          className="volunteer-picker-switch"
          role="radiogroup"
          aria-label="Volunteer or someone else"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              const next = mode === "volunteer" ? "custom" : "volunteer";
              if (next === "volunteer" && rosterFailed) return;
              switchTo(next);
              e.currentTarget
                .querySelector<HTMLElement>(`[data-mode="${next}"]`)
                ?.focus();
            }
          }}
        >
          <button
            type="button"
            role="radio"
            data-mode="volunteer"
            aria-checked={!custom}
            tabIndex={custom ? -1 : 0}
            disabled={rosterFailed}
            onClick={() => switchTo("volunteer")}
          >
            Volunteer
          </button>
          <button
            type="button"
            role="radio"
            data-mode="custom"
            aria-checked={custom}
            tabIndex={custom ? 0 : -1}
            onClick={() => switchTo("custom")}
          >
            Someone else
          </button>
        </div>
      )}
      <div className="volunteer-picker-field" ref={fieldRef}>
        {custom ? (
          <svg
            className="volunteer-picker-icon"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path d="M3 13h2.5L13 5.5 10.5 3 3 10.5z" />
          </svg>
        ) : (
          <svg
            className="volunteer-picker-icon"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" />
          </svg>
        )}
        <input
          id={inputId}
          className="volunteer-picker-input"
          type="text"
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={
            expanded && active >= 0 && active < rowCount
              ? `${listId}-${active}`
              : undefined
          }
          autoComplete="off"
          // Typing a name needs nothing from the roster, so only a picker
          // that takes nobody else waits for it.
          disabled={!allowCustom && volunteers === null}
          placeholder={
            custom
              ? "Type any name — a group, a visitor…"
              : (placeholder ??
                (loading ? "Loading the roster…" : "Search the roster"))
          }
          value={shown}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
            // Wandering off mid-search leaves the pick as it was.
            if (!custom && value !== null) setTyped(null);
          }}
          onChange={(e) => {
            const text = e.target.value;
            setTyped(text);
            setOpen(true);
            if (custom) {
              setActive(-1);
              onChange(text.trim() ? { custom: text.trim() } : null);
            } else {
              setActive(text.trim() === "" ? -1 : 0);
              if (value !== null) onChange(null);
            }
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {!open && status}
      {popup && (
        <PickerPopover anchor={fieldRef} className="volunteer-picker-popup">
          {popup}
        </PickerPopover>
      )}
    </div>
  );
}

// The name the field shows for a pick: a volunteer's full name, or a custom
// entry as typed.
function nameOf(person: PersonRef | null, volunteers: Volunteer[] | null) {
  if (person === null) return "";
  if ("custom" in person) return person.custom;
  return volunteers?.find((v) => v.id === person.volunteerId)?.fullName ?? "";
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const at =
    query === "" ? -1 : text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="volunteer-picker-match">
        {text.slice(at, at + query.length)}
      </mark>
      {text.slice(at + query.length)}
    </>
  );
}

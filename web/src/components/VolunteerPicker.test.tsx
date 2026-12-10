import { describe, expect, mock, test } from "bun:test";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import VolunteerPicker from "./VolunteerPicker";
import type { PersonRef, Volunteer } from "../types";

function volunteer(id: string, fullName: string, active = true): Volunteer {
  return {
    id,
    name: fullName.split(" ")[0],
    fullName,
    roles: [],
    group: null,
    gender: null,
    active,
  };
}

const ROSTER = [
  volunteer("sam", "Sam Ahmed"),
  volunteer("amara", "Amara Okafor"),
  volunteer("liam", "Liam Kelly", false),
];

// Holds the pick as a caller does, and reports each one.
function Harness({
  volunteers = ROSTER,
  volunteersError = null,
  customEntries = null,
  allowCustom,
  onChange = () => {},
}: {
  volunteers?: Volunteer[] | null;
  volunteersError?: string | null;
  customEntries?: string[] | null;
  allowCustom?: boolean;
  onChange?: (person: PersonRef | null) => void;
}) {
  const [value, setValue] = useState<PersonRef | null>(null);
  return (
    <VolunteerPicker
      label="Who"
      volunteers={volunteers}
      volunteersError={volunteersError}
      customEntries={customEntries}
      allowCustom={allowCustom}
      value={value}
      onChange={(person) => {
        setValue(person);
        onChange(person);
      }}
    />
  );
}

function field() {
  return screen.getByRole("combobox", { name: "Who" }) as HTMLInputElement;
}

function type(text: string) {
  fireEvent.focus(field());
  fireEvent.change(field(), { target: { value: text } });
}

function switchTo(mode: "Volunteer" | "Someone else") {
  fireEvent.click(screen.getByRole("radio", { name: mode }));
}

function options() {
  return screen.queryAllByRole("option").map((o) => o.textContent);
}

describe("VolunteerPicker", () => {
  test("lists the active by name, then the inactive, marked", () => {
    render(<Harness />);
    fireEvent.focus(field());
    expect(options()).toEqual([
      "Amara Okafor",
      "Sam Ahmed",
      "Liam Kelly · not active",
    ]);
  });

  test("typing filters the roster by any part of the name", () => {
    render(<Harness />);
    type("am");
    expect(options()).toEqual([
      "Amara Okafor",
      "Sam Ahmed",
      "Liam Kelly · not active",
    ]);
  });

  // The way to somebody off the roster is never hidden: a search that finds
  // nobody points at it, carrying what was typed across.
  test("a name the roster lacks crosses over to someone else", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(<Harness onChange={onChange} />);
    type("Redbridge youth group");
    expect(
      screen.getByText("Nobody on the roster matches “Redbridge youth group”."),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Use “Redbridge youth group” as someone else →",
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith({
      custom: "Redbridge youth group",
    });
    expect(screen.getByRole("radio", { name: "Someone else" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(field().value).toBe("Redbridge youth group");
  });

  test("someone else takes what is typed, and says it is a new name", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(<Harness onChange={onChange} />);
    switchTo("Someone else");
    type("  St Mary's Church ");
    expect(onChange).toHaveBeenLastCalledWith({ custom: "St Mary's Church" });
    expect(
      screen.getByText("＋ “St Mary's Church” will be added as a new name."),
    ).toBeTruthy();

    fireEvent.change(field(), { target: { value: "  " } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  test("names used recently are suggested A–Z, filtered by what is typed", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(
      <Harness
        onChange={onChange}
        customEntries={["Ilford Rotary", "Redbridge youth group", "St Mary's"]}
      />,
    );
    switchTo("Someone else");
    fireEvent.focus(field());
    expect(screen.getByText("Used recently")).toBeTruthy();
    expect(options()).toEqual([
      "Ilford Rotary",
      "Redbridge youth group",
      "St Mary's",
    ]);

    type("red");
    expect(options()).toEqual(["Redbridge youth group"]);
    // The test DOM spaces the highlighted part off from the rest of the name.
    fireEvent.click(screen.getByRole("option", { name: /^Red\s?bridge/ }));
    expect(onChange).toHaveBeenLastCalledWith({
      custom: "Redbridge youth group",
    });
    expect(screen.getByText("✓ Used recently.")).toBeTruthy();
  });

  // Typing a volunteer's name as free text would lose who they are; the
  // picker says so but does not refuse it.
  test("someone else naming a volunteer is offered the volunteer instead", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(<Harness onChange={onChange} />);
    switchTo("Someone else");
    type("sam ahmed");
    expect(screen.getByText(/Sam Ahmed is on the roster/)).toBeTruthy();
    expect(onChange).toHaveBeenLastCalledWith({ custom: "sam ahmed" });

    fireEvent.click(
      screen.getByRole("button", { name: "Use the volunteer instead" }),
    );
    expect(onChange).toHaveBeenLastCalledWith({ volunteerId: "sam" });
    expect(screen.getByRole("radio", { name: "Volunteer" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("arrow keys move through the list, Enter picks, Escape closes", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(<Harness onChange={onChange} />);
    type("a");
    // Typing makes the first match active; one step down is the second.
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith({ volunteerId: "sam" });
    expect(field().value).toBe("Sam Ahmed");
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.change(field(), { target: { value: "Li" } });
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("editing a pick takes it back", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(<Harness onChange={onChange} />);
    type("Sam");
    fireEvent.click(screen.getByRole("option", { name: "Sam Ahmed" }));
    fireEvent.change(field(), { target: { value: "Sam A" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  test("a roster that failed still takes a typed name", () => {
    const onChange = mock<(person: PersonRef | null) => void>();
    render(
      <Harness
        volunteers={null}
        volunteersError="offline"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole("radio", { name: "Volunteer" })).toBeDisabled();
    type("Ada");
    expect(onChange).toHaveBeenLastCalledWith({ custom: "Ada" });
  });

  test("with custom entry off, there is no switch and only the roster", () => {
    render(<Harness allowCustom={false} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    type("Redbridge");
    expect(options()).toEqual([]);
    expect(
      screen.getByText("Nobody on the roster matches “Redbridge”."),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /as someone else/ }),
    ).toBeNull();
  });

  test("with custom entry off, it waits for the roster", () => {
    render(
      <Harness allowCustom={false} volunteers={null} volunteersError={null} />,
    );
    expect(field()).toBeDisabled();
  });
});

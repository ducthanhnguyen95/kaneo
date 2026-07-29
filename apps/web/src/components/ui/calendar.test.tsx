import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Calendar } from "./calendar";

afterEach(cleanup);

function Harness({ initial }: { initial?: Date }) {
  const [selected, setSelected] = useState<Date | undefined>(initial);
  return (
    <>
      <Calendar
        mode="single"
        selected={selected}
        onSelect={setSelected}
        defaultMonth={initial}
      />
      <output>{selected ? selected.toDateString() : "none"}</output>
    </>
  );
}

const today = new Date();

const todayButton = () =>
  document.querySelector<HTMLButtonElement>('[data-slot="calendar-today"]');
const clearButton = () =>
  document.querySelector<HTMLButtonElement>('[data-slot="calendar-clear"]');

describe("Calendar", () => {
  it("marks today's cell so it is visibly highlighted", () => {
    render(<Harness />);
    const cell = document.querySelector("[data-today]");
    expect(cell).not.toBeNull();
    expect(cell?.className).toContain("bg-accent");
  });

  it("Today button jumps to and selects today from another month", () => {
    const farBack = new Date(today.getFullYear(), today.getMonth() - 3, 12);
    render(<Harness initial={farBack} />);

    expect(document.querySelector("[data-today]")).toBeNull();

    fireEvent.click(todayButton() as HTMLButtonElement);

    expect(screen.getByText(today.toDateString())).toBeInTheDocument();
    expect(
      document.querySelector("[data-today][data-selected]"),
    ).not.toBeNull();
  });

  it("Today button keeps today selected instead of toggling it off", () => {
    render(<Harness initial={today} />);
    fireEvent.click(todayButton() as HTMLButtonElement);
    expect(screen.getByText(today.toDateString())).toBeInTheDocument();
  });

  it("Clear resets the selection and then disables itself", () => {
    render(<Harness initial={today} />);
    expect(screen.getByText(today.toDateString())).toBeInTheDocument();

    fireEvent.click(clearButton() as HTMLButtonElement);

    expect(screen.getByText("none")).toBeInTheDocument();
    expect(clearButton()).toBeDisabled();
  });

  // The bulk toolbars pass onSelect but no `selected` — there is no single
  // current date, yet Clear must still null the date on every picked task.
  it("Clear stays usable when the caller passes no selected date", () => {
    const onSelect = vi.fn();
    render(<Calendar mode="single" onSelect={onSelect} />);

    expect(clearButton()).not.toBeDisabled();
    fireEvent.click(clearButton() as HTMLButtonElement);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toBeUndefined();
  });

  it("disables the Today button when today is out of range", () => {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    render(<Calendar mode="single" disabled={{ before: tomorrow }} />);
    expect(todayButton()).toBeDisabled();
  });
});

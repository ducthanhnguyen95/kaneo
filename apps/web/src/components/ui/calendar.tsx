"use client";

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
} from "lucide-react";
import type * as React from "react";
import { DayPicker, dateMatchModifiers, useDayPicker } from "react-day-picker";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useUserPreferencesStore } from "@/store/user-preferences";

const buttonClassNames =
  "relative flex size-(--cell-size) text-base sm:text-sm items-center justify-center rounded-lg text-foreground not-in-data-selected:hover:bg-accent disabled:pointer-events-none disabled:opacity-64 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

// ponytail: typed as single mode — every Calendar usage in the app is mode="single".
// The runtime calls are mode-agnostic, so range/multiple still work if ever added.
function CalendarFooter() {
  const { t } = useTranslation();
  const { goToMonth, select, isSelected, selected, dayPickerProps } =
    useDayPicker<{ mode: "single" }>();

  const today = new Date();
  const todayOutOfRange = dayPickerProps.disabled
    ? dateMatchModifiers(today, dayPickerProps.disabled)
    : false;

  // Callers that pass `selected` own the value, so there is nothing to clear
  // when it is empty. Callers that only pass `onSelect` (the bulk toolbars
  // clearing a date across many tasks) have no value here, so always allow it.
  const nothingToClear = "selected" in dayPickerProps && !selected;
  // `required` pickers may not be cleared, so there is nothing to call.
  const onSelect =
    dayPickerProps.mode === "single" && !dayPickerProps.required
      ? dayPickerProps.onSelect
      : undefined;

  return (
    <div className="flex items-center justify-between">
      <Button
        type="button"
        variant="link"
        size="sm"
        data-slot="calendar-clear"
        disabled={nothingToClear || !onSelect}
        className="text-primary"
        onClick={(e) => onSelect?.(undefined, today, {}, e)}
      >
        {t("common:actions.clear")}
      </Button>
      <Button
        type="button"
        variant="link"
        size="sm"
        data-slot="calendar-today"
        disabled={todayOutOfRange}
        className="text-primary"
        onClick={(e) => {
          goToMonth(today);
          if (!isSelected?.(today)) {
            select?.(today, {}, e);
          }
        }}
      >
        {t("common:actions.today")}
      </Button>
    </div>
  );
}

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  components: userComponents,
  weekStartsOn: weekStartsOnProp,
  footer = <CalendarFooter />,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  const preferredWeekStartsOn = useUserPreferencesStore(
    (state) => state.weekStartsOn,
  );
  const defaultClassNames = {
    button_next: buttonClassNames,
    button_previous: buttonClassNames,
    caption_label:
      "text-base sm:text-sm font-medium flex items-center gap-2 h-full",
    day: "size-(--cell-size) text-sm py-px",
    day_button: cn(
      buttonClassNames,
      "in-[[data-selected]:not(.range-middle)]:transition-[color,background-color,border-radius,box-shadow] in-data-disabled:pointer-events-none focus-visible:z-1 in-data-selected:bg-primary in-data-selected:text-primary-foreground in-data-disabled:text-muted-foreground/70 in-data-disabled:line-through in-data-outside:text-muted-foreground/70 in-data-selected:in-data-outside:text-primary-foreground outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px] in-[.range-start:not(.range-end)]:rounded-e-none in-[.range-end:not(.range-start)]:rounded-s-none in-[.range-middle]:rounded-none in-[.range-middle]:in-data-selected:bg-accent in-[.range-middle]:in-data-selected:text-foreground",
    ),
    dropdown: "absolute bg-popover inset-0 opacity-0",
    dropdown_root:
      "relative has-focus:border-ring has-focus:ring-ring/50 has-focus:ring-[3px] border border-input shadow-xs/5 rounded-lg px-[calc(--spacing(3)-1px)] h-9 sm:h-8 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:-me-1",
    dropdowns:
      "w-full flex items-center text-base sm:text-sm justify-center h-(--cell-size) gap-1.5 *:[span]:font-medium",
    footer: "mt-1 border-t border-border pt-1",
    hidden: "invisible",
    month: "w-full",
    month_caption:
      "relative mx-(--cell-size) px-1 mb-1 flex h-(--cell-size) items-center justify-center z-2",
    months: "relative flex flex-col sm:flex-row gap-2",
    nav: "absolute top-0 flex w-full justify-between z-1",
    outside:
      "text-muted-foreground data-selected:bg-accent/50 data-selected:text-muted-foreground",
    range_end: "range-end",
    range_middle: "range-middle",
    range_start: "range-start",
    today:
      "[&:not([data-selected])>*]:bg-accent [&:not([data-selected])>*]:font-semibold [&:not([data-selected])>*]:ring-1 [&:not([data-selected])>*]:ring-primary/40 [&:not([data-selected])>*]:ring-inset *:after:pointer-events-none *:after:absolute *:after:bottom-1 *:after:start-1/2 *:after:z-1 *:after:size-[3px] *:after:-translate-x-1/2 *:after:rounded-full *:after:bg-primary [&[data-selected]:not(.range-middle)>*]:after:bg-background [&[data-disabled]>*]:after:bg-foreground/30 *:after:transition-colors",
    week_number:
      "size-(--cell-size) p-0 text-xs font-medium text-muted-foreground/70",
    weekday:
      "size-(--cell-size) p-0 text-xs font-medium text-muted-foreground/70",
  };
  const mergedClassNames: typeof defaultClassNames = Object.keys(
    defaultClassNames,
  ).reduce(
    (acc, key) => {
      const userClass = classNames?.[key as keyof typeof classNames];
      const baseClass =
        defaultClassNames[key as keyof typeof defaultClassNames];

      acc[key as keyof typeof defaultClassNames] = userClass
        ? cn(baseClass, userClass)
        : baseClass;

      return acc;
    },
    { ...defaultClassNames } as typeof defaultClassNames,
  );

  const defaultComponents = {
    Chevron: ({
      className,
      orientation,
      ...props
    }: {
      className?: string;
      orientation?: "left" | "right" | "up" | "down";
    }) => {
      if (orientation === "left") {
        return (
          <ChevronLeftIcon
            className={cn(className, "rtl:rotate-180")}
            {...props}
            aria-hidden="true"
          />
        );
      }

      if (orientation === "right") {
        return (
          <ChevronRightIcon
            className={cn(className, "rtl:rotate-180")}
            {...props}
            aria-hidden="true"
          />
        );
      }

      return (
        <ChevronsUpDownIcon
          className={className}
          {...props}
          aria-hidden="true"
        />
      );
    },
  };

  const mergedComponents = {
    ...defaultComponents,
    ...userComponents,
  };

  return (
    <DayPicker
      className={cn(
        "w-fit [--cell-size:--spacing(10)] sm:[--cell-size:--spacing(9)]",
        className,
      )}
      classNames={mergedClassNames}
      components={mergedComponents}
      data-slot="calendar"
      footer={footer}
      formatters={{
        formatMonthDropdown: (date) =>
          date.toLocaleString("default", { month: "short" }),
      }}
      mode="single"
      showOutsideDays={showOutsideDays}
      weekStartsOn={weekStartsOnProp ?? preferredWeekStartsOn}
      {...props}
    />
  );
}

export { Calendar };

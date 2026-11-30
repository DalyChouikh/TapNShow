"use client";

import { Popover as PopoverPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Radix popover root (state + accessibility). */
export function Popover(props: ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

/** Element that opens the popover (use `asChild` with our own button). */
export function PopoverTrigger(
  props: ComponentProps<typeof PopoverPrimitive.Trigger>,
) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

/**
 * Neobrutalist floating panel: outline, card radius, hard shadow; pops in unless reduced motion.
 * Keeps a 16 px gap from the screen edges when it has to shift to fit (phones).
 * Never taller than the room Radix measures on its side (#435): Radix flips and shifts sideways
 * but doesn't move a panel up or down, so on a 320 x 568 phone a tall one ran off the top. A
 * `Command` list shrinks to fit and keeps its own scroll; content that can't shrink (the calendar)
 * scrolls inside the panel.
 */
export function PopoverContent({
  className,
  align = "start",
  sideOffset = 6,
  collisionPadding = 16,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-50 flex max-h-(--radix-popover-content-available-height) w-72 origin-(--radix-popover-content-transform-origin) flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-card border-[length:var(--tn-border-width)] border-outline bg-surface p-2 text-ink shadow-brutal outline-hidden data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 motion-reduce:animate-none",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
